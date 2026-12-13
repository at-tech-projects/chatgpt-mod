import { Effect, Queue, Schema } from "effect"

import { SessionError, type SessionEvent, Sessions, type SessionThread } from "./sessions.ts"

interface Limits {
  readonly chatId: string
  /** Fraction of the known context window, in (0, 1]. */
  readonly threshold: number
  /** After confirmation, wait for a reading below this fraction. Defaults to threshold. */
  readonly rearmBelow?: number
}

interface Options<E, R, E2, R2, R3> extends Limits {
  /** Recheck plugin policy after each idle read. False defers this attempt. */
  readonly guard?: (
    thread: SessionThread,
    stage: "save" | "compact",
  ) => Effect.Effect<boolean, SessionError | E, R>
  /** Persist the checkpoint for the usage turn. A failure prevents the request. */
  readonly save: (turnId: string) => Effect.Effect<void, E, R>
  /** Reconcile from durable state for the confirmed turn, including native compactions. */
  readonly resume: (turnId: string) => Effect.Effect<void, E2, R2>
  readonly onError?: (error: SessionError | E | E2) => Effect.Effect<void, never, R3>
}

type Check = { readonly kind: "check"; readonly turnId: string }
type Work = Check | { readonly kind: "resume"; readonly turnId: string }

// Shared by subscriptions to the same service. Null denotes a request without a native turn id.
interface Cycle {
  checking: Check | null
  readonly pending: Set<string | null>
  readonly confirmed: Set<string>
  minimum: number
}

const requests = new WeakMap<Sessions["Service"], Map<string, Cycle>>()

const pendingFor = (sessions: Sessions["Service"], chatId: string): Cycle => {
  const chats = requests.get(sessions) ?? new Map<string, Cycle>()
  requests.set(sessions, chats)
  const cycle = chats.get(chatId) ?? {
    checking: null,
    pending: new Set<string | null>(),
    confirmed: new Set<string>(),
    minimum: 0,
  }
  chats.set(chatId, cycle)
  return cycle
}

interface State {
  readonly cycle: Cycle
  closed: boolean
  busy: boolean
  activeTurn: string | null
  turnId: string | null
  check: Check | null
}

const validId = Schema.is(Schema.NonEmptyString.check(Schema.isTrimmed()))

const contextRatio = ({
  modelContextWindow,
  last,
  turnId,
}: Extract<SessionEvent, { kind: "token-usage" }>) =>
  validId(turnId) &&
  modelContextWindow !== null &&
  Number.isSafeInteger(modelContextWindow) &&
  modelContextWindow > 0 &&
  Number.isSafeInteger(last.totalTokens) &&
  last.totalTokens >= 0
    ? last.totalTokens / modelContextWindow
    : null

const activity = (state: State, event: SessionEvent) => {
  if (event.kind === "status") {
    state.busy = event.status.type !== "idle"
  } else if (event.kind === "turn-started") {
    state.activeTurn = event.turn.id
    if (state.turnId !== state.activeTurn) state.turnId = null
  } else if (event.kind === "turn-completed") {
    if (state.activeTurn !== null && state.activeTurn !== event.turn.id) return false
    state.activeTurn = null
  } else if (["archived", "closed", "deleted"].includes(event.kind)) {
    state.closed = true
    state.turnId = null
  } else if (event.kind === "reverted") {
    state.turnId = null
  } else return false
  return true
}

const update = (state: State, event: SessionEvent, limits: Limits) => {
  if (event.kind === "started" || event.kind === "unarchived") {
    if (event.kind === "started" && event.thread.id !== event.threadId) return false
    state.closed = false
    state.busy = event.kind === "started" && event.thread.status.type !== "idle"
    state.activeTurn = null
    state.turnId = null
    return true
  }
  if (state.closed) return false
  if (event.kind !== "token-usage") return activity(state, event)
  if (state.activeTurn !== null && state.activeTurn !== event.turnId) return false
  state.turnId = aboveThreshold(state.cycle, event, limits) ? event.turnId : null
  return true
}

const aboveThreshold = (
  cycle: Cycle,
  event: Extract<SessionEvent, { kind: "token-usage" }>,
  { threshold, rearmBelow = threshold }: Limits,
) => {
  const ratio = contextRatio(event)
  if (ratio === null) return false
  cycle.minimum = Math.min(cycle.minimum, ratio)
  return cycle.minimum < rearmBelow && ratio >= threshold
}

const nativeStart = (event: SessionEvent) =>
  event.kind === "item-started" &&
  event.item.kind === "other" &&
  event.item.type === "contextCompaction"
    ? event.turnId
    : null

const schedule = (state: State, queue: Queue.Queue<Work>) => {
  if (state.busy || state.activeTurn !== null || state.turnId === null) {
    state.check = null
  } else if (state.check?.turnId !== state.turnId) {
    state.check = { kind: "check", turnId: state.turnId }
    Queue.offerUnsafe(queue, state.check)
  }
}

// Invalidate stale work synchronously, including while a checkpoint or a read is suspended.
const observe = (limits: Limits, sessions: Sessions["Service"], queue: Queue.Queue<Work>) => {
  const { chatId } = limits
  const cycle = pendingFor(sessions, chatId)
  const { pending } = cycle
  const confirmed = new Set(cycle.confirmed)
  const state: State = {
    cycle,
    closed: false,
    busy: false,
    activeTurn: null,
    turnId: null,
    check: null,
  }
  const listen = (event: SessionEvent) => {
    if (event.threadId !== chatId) return
    if (event.kind === "compacted") {
      if (!validId(event.turnId) || confirmed.has(event.turnId)) return
      confirmed.add(event.turnId)
      cycle.confirmed.add(event.turnId)
      pending.delete(null)
      pending.delete(event.turnId)
      cycle.minimum = Infinity
      state.turnId = null
      state.check = null
      Queue.offerUnsafe(queue, { kind: "resume", turnId: event.turnId })
      return
    }
    const started = nativeStart(event)
    if (started !== null && validId(started) && !confirmed.has(started)) {
      pending.delete(null)
      pending.add(started)
      state.check = null
      return
    }
    if (update(state, event, limits) && pending.size === 0) schedule(state, queue)
  }
  const current = (check: Check) => state.check === check && pending.size === 0
  const finish = (work: Work) =>
    Effect.sync(() => {
      if (state.check === work) state.check = null
      if (cycle.checking === work) cycle.checking = null
    })
  return { listen, current, cycle, finish }
}

const validLimits = ({ chatId, threshold, rearmBelow = threshold }: Limits) =>
  validId(chatId) &&
  Number.isFinite(threshold) &&
  Number.isFinite(rearmBelow) &&
  0 < rearmBelow &&
  rearmBelow <= threshold &&
  threshold <= 1

/** Observe one chat until scope close. Only a completion can release an uncertain request. */
export const watchAutoCompaction = <E, R, E2, R2, R3 = never>(options: Options<E, R, E2, R2, R3>) =>
  Effect.gen(function* () {
    const { chatId, threshold, rearmBelow = threshold, guard, save, resume, onError } = options
    const limits = { chatId, threshold, rearmBelow }
    if (!validLimits(limits)) {
      return yield* new SessionError({ reason: "invalid", message: "Invalid compaction options" })
    }
    const sessions = yield* Sessions
    const queue = yield* Queue.unbounded<Work>()
    const { listen, current, cycle, finish } = observe(limits, sessions, queue)
    const ready = (check: Check, stage: "save" | "compact") =>
      Effect.gen(function* () {
        if (!current(check)) return null
        const thread = yield* sessions.read(chatId, { includeTurns: true })
        if (
          !current(check) ||
          thread.id !== chatId ||
          !validId(thread.sessionId) ||
          thread.status.type !== "idle" ||
          thread.turns.some((turn) => turn.status === "inProgress")
        )
          return null
        if (guard && !(yield* guard(thread, stage))) return null
        return current(check) ? thread.sessionId : null
      })
    const report = (error: SessionError | E | E2) =>
      onError?.(error) ?? Effect.logWarning("[chatgpt-mod] Automatic compaction failed")
    yield* sessions.onEvent(listen)
    yield* Queue.take(queue).pipe(
      Effect.flatMap((work) =>
        Effect.gen(function* () {
          if (work.kind === "resume") return yield* resume(work.turnId)
          if (cycle.checking !== null) return
          cycle.checking = work
          const sessionId = yield* ready(work, "save")
          if (sessionId === null) return
          yield* save(work.turnId)
          if ((yield* ready(work, "compact")) !== sessionId) return
          cycle.pending.add(null)
          yield* sessions
            .compact(chatId)
            .pipe(Effect.catch(report), Effect.forkChild({ startImmediately: true }))
        }).pipe(Effect.ensuring(finish(work))),
      ),
      Effect.catch(report),
      Effect.forever,
      Effect.forkScoped,
    )
  })
