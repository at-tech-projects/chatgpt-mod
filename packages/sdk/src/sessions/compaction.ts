import { Effect, Queue } from "effect"

import { writable } from "../reactivity/readable.ts"
import {
  aboveThreshold,
  type Limits,
  nativeStart,
  validId,
  validLimits,
} from "./compaction-signals.ts"
import { SessionError, type SessionEvent, Sessions, type SessionThread } from "./sessions.ts"

interface Options<E, R, E2, R2, R3> extends Limits {
  /** Recheck plugin policy after each idle read. False defers this attempt. */
  readonly guard?: (
    thread: SessionThread,
    stage: "save" | "compact",
    explicit: boolean,
  ) => Effect.Effect<boolean, SessionError | E, R>
  /** Persist the checkpoint for the usage turn or explicit request id. A failure prevents the request. */
  readonly save: (turnId: string) => Effect.Effect<void, E, R>
  /** Reconcile from durable state for the confirmed turn, including native compactions. */
  readonly resume: (turnId: string) => Effect.Effect<void, E2, R2>
  readonly onError?: (error: SessionError | E | E2) => Effect.Effect<void, never, R3>
}

type Check = { readonly kind: "check"; readonly turnId: string; readonly explicit: boolean }
type Work = Check | { readonly kind: "resume"; readonly turnId: string }

// Shared by subscriptions to the same service. Null denotes a request without a native turn id.
class Cycle {
  checking: Check | null = null
  readonly pending = new Set<string | null>()
  readonly confirmed = new Set<string>()
  minimum = 0
}

const requests = new WeakMap<Sessions["Service"], Map<string, Cycle>>()

const pendingFor = (sessions: Sessions["Service"], chatId: string): Cycle => {
  const chats = requests.get(sessions) ?? new Map<string, Cycle>()
  requests.set(sessions, chats)
  const cycle = chats.get(chatId) ?? new Cycle()
  chats.set(chatId, cycle)
  return cycle
}

class State {
  closed = false
  busy = false
  activeTurn: string | null = null
  turnId: string | null = null
  requested: string | null = null
  check: Check | null = null
}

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
    state.requested = null
    state.closed = true
    state.turnId = null
  } else if (event.kind === "reverted") {
    state.requested = null
    state.turnId = null
  } else return false
  return true
}

const update = (state: State, event: SessionEvent, limits: Limits, cycle: Cycle) => {
  if (event.kind === "started" || event.kind === "unarchived") {
    if (event.kind === "started" && event.thread.id !== event.threadId) return false
    state.requested = null
    state.closed = false
    state.busy = event.kind === "started" && event.thread.status.type !== "idle"
    state.activeTurn = null
    state.turnId = null
    return true
  }
  if (state.closed) return false
  if (event.kind !== "token-usage") return activity(state, event)
  if (state.activeTurn !== null && state.activeTurn !== event.turnId) return false
  state.turnId = aboveThreshold(cycle, event, limits) ? event.turnId : null
  return true
}

const schedule = (state: State, queue: Queue.Queue<Work>) => {
  const turnId = state.requested ?? state.turnId
  const explicit = state.requested !== null
  if (state.busy || state.activeTurn !== null || turnId === null) {
    state.check = null
  } else if (state.check?.turnId !== turnId || state.check.explicit !== explicit) {
    state.check = { kind: "check", turnId, explicit }
    Queue.offerUnsafe(queue, state.check)
  }
}

// Invalidate stale work synchronously, including while a checkpoint or a read is suspended.
const observe = (limits: Limits, sessions: Sessions["Service"], queue: Queue.Queue<Work>) => {
  const cycle = pendingFor(sessions, limits.chatId)
  const { pending } = cycle
  const confirmed = new Set(cycle.confirmed)
  const status = writable<"idle" | "queued" | "pending">(pending.size > 0 ? "pending" : "idle")
  const state = new State()
  const refresh = () => {
    status.set(pending.size > 0 ? "pending" : "idle")
  }
  const confirm = (turnId: string) => {
    if (!validId(turnId) || confirmed.has(turnId)) return
    confirmed.add(turnId)
    cycle.confirmed.add(turnId)
    pending.delete(null)
    pending.delete(turnId)
    cycle.minimum = Infinity
    state.requested = null
    state.turnId = null
    state.check = null
    Queue.offerUnsafe(queue, { kind: "resume", turnId })
    refresh()
  }
  // Some builds only report the compaction item start and the end of its turn.
  const settle = (event: SessionEvent) => {
    if (event.kind === "compacted") confirm(event.turnId)
    else if (event.kind === "turn-completed" && pending.has(event.turn.id)) {
      if (event.turn.status === "completed") confirm(event.turn.id)
      else if (pending.delete(event.turn.id)) refresh()
    }
    return event.kind === "compacted"
  }
  const listen = (event: SessionEvent) => {
    if (event.threadId !== limits.chatId || settle(event)) return
    const started = nativeStart(event)
    if (started !== null && validId(started) && !confirmed.has(started)) {
      pending.delete(null)
      pending.add(started)
      state.requested = null
      status.set("pending")
      state.check = null
      return
    }
    if (update(state, event, limits, cycle) && pending.size === 0) {
      if (state.requested === null) status.set("idle")
      schedule(state, queue)
    }
  }
  return { listen, cycle, status, state }
}

const controller = (
  { state, cycle, status }: ReturnType<typeof observe>,
  queue: Queue.Queue<Work>,
) => {
  const request = (id: string) => {
    if (!validId(id) || state.closed || cycle.pending.size > 0 || state.requested !== null)
      return false
    state.requested = id
    status.set("queued")
    schedule(state, queue)
    return true
  }
  const finish = (work: Work) =>
    Effect.sync(() => {
      if (state.check === work) {
        state.check = null
        state.requested = null
        status.set(cycle.pending.size > 0 ? "pending" : "idle")
      }
      if (cycle.checking === work) cycle.checking = null
    })
  return { request, finish }
}

const checkIdle =
  <E, R>(
    { chatId, guard }: Pick<Options<E, R, never, never, never>, "chatId" | "guard">,
    sessions: Sessions["Service"],
    { state, cycle }: ReturnType<typeof observe>,
  ) =>
  (check: Check, stage: "save" | "compact") =>
    Effect.gen(function* () {
      const current = () => state.check === check && cycle.pending.size === 0
      if (!current()) return null
      const thread = yield* sessions.read(chatId, { includeTurns: true })
      if (!current() || thread.id !== chatId || !validId(thread.sessionId)) return null
      if (
        thread.status.type !== "idle" ||
        thread.turns.some((turn) => turn.status === "inProgress")
      ) {
        state.check = null
        return null
      }
      if (guard && !(yield* guard(thread, stage, check.explicit))) return null
      return current() ? thread.sessionId : null
    })

/** Observe one chat until scope close. Only a completion can release an uncertain request. */
export const watchCompaction = <E, R, E2, R2, R3 = never>(options: Options<E, R, E2, R2, R3>) =>
  Effect.gen(function* () {
    const { chatId, save, resume, onError } = options
    if (!validLimits(options)) {
      return yield* new SessionError({ reason: "invalid", message: "Invalid compaction options" })
    }
    const sessions = yield* Sessions
    const queue = yield* Queue.unbounded<Work>()
    const observer = observe({ ...options }, sessions, queue)
    const { listen, cycle, status, state } = observer
    const { request, finish } = controller(observer, queue)
    const ready = checkIdle(options, sessions, observer)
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
          status.set("pending")
          yield* sessions
            .compact(chatId)
            .pipe(Effect.catch(report), Effect.forkChild({ startImmediately: true }))
        }).pipe(Effect.ensuring(finish(work))),
      ),
      Effect.catch(report),
      Effect.forever,
      Effect.forkScoped,
    )
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        state.closed = true
      }),
    )
    return { request, status: { get: status.get, subscribe: status.subscribe } }
  })

export const watchAutoCompaction = <E, R, E2, R2, R3 = never>(options: Options<E, R, E2, R2, R3>) =>
  watchCompaction(options).pipe(Effect.asVoid)
