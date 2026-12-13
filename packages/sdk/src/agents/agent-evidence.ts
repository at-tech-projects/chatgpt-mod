import { Effect, Equal, Queue, Schema, Semaphore } from "effect"

import { type SessionError, Sessions, type SessionTurn } from "../sessions/sessions.ts"
import { defineStore, openStorage, type StorageClient, type StorageError } from "../storage.ts"
import { AgentJob } from "./agent-jobs.ts"
import { agentResult } from "./agent-queries.ts"
import { type AgentJobError, type AgentScope, Id, issue } from "./agent-scope.ts"

type Action<A> = Effect.Effect<A, AgentJobError | StorageError | SessionError>

const Item = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("agent-message"), id: Schema.String, text: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("command"),
    id: Schema.String,
    command: Schema.String,
    logicalCommand: Schema.optionalKey(Schema.NonEmptyString),
    status: Schema.String,
    exitCode: Schema.NullOr(Schema.Int),
    output: Schema.Null,
  }),
])

const Proof = Schema.Struct({
  projectId: Id,
  parentId: Id,
  jobId: Id,
  agentId: Id,
  turnId: Id,
  // Only successful turns were stored before retirement support.
  status: Schema.optionalKey(Schema.Literals(["interrupted", "failed"])),
  items: Schema.Array(Item),
  retired: Schema.Boolean,
})
type Proof = typeof Proof.Type
const proofs = defineStore("agent-evidence", 1, Schema.Array(Proof))

// Only a rejected CAS is safe to repeat. A lost reply may already have reserved the turn.
const conflicts = {
  times: 2,
  while: (error: AgentJobError | SessionError | StorageError) =>
    error._tag === "StorageError" && error.code === "Conflict",
}

// Copy only the public evidence fields, without prompts, reasoning or command output.
const project = (turn: SessionTurn) => {
  const items: (typeof Item.Type)[] = []
  for (const item of turn.items) {
    if (item.kind === "agent-message") items.push({ kind: item.kind, id: item.id, text: item.text })
    if (item.kind === "command") {
      const { kind, id, command, logicalCommand, status, exitCode } = item
      items.push({
        kind,
        id,
        command,
        status,
        exitCode,
        output: null,
        ...(logicalCommand === undefined ? {} : { logicalCommand }),
      })
    }
  }
  return items
}

// Older proofs contain only the raw command. Compare all recorded fields and keep the
// original snapshot, even if a newer adapter now supplies additional evidence.
const matchesLive = (saved: Proof["items"], live: Proof["items"]) =>
  saved.length === live.length &&
  saved.every((item, index) => {
    const current = live[index]
    if (
      item.kind === "command" &&
      item.logicalCommand === undefined &&
      current?.kind === "command"
    ) {
      const { logicalCommand: _, ...original } = current
      return Equal.equals(item, original)
    }
    return Equal.equals(item, current)
  })

const restored = ({ turnId, items, status }: Proof): SessionTurn => ({
  id: turnId,
  rootTurnId: null,
  status: status ?? "completed",
  itemsView: "full",
  items,
  error: null,
  startedAt: null,
  completedAt: null,
  durationMs: null,
})

const matchesJob = (proof: Proof, scope: AgentScope, job: AgentJob) =>
  proof.projectId === scope.projectId &&
  proof.parentId === job.parentId &&
  proof.agentId === job.agentId &&
  (proof.status ?? "completed") === job.status &&
  proof.turnId === job.turnId

const lookup = (
  storage: StorageClient,
  scope: AgentScope,
  job: AgentJob,
  status: Exclude<SessionTurn["status"], "inProgress"> = "completed",
) =>
  Effect.gen(function* () {
    if (!Schema.is(AgentJob)(job)) return yield* issue("InvalidInput")
    if (job.parentId !== scope.chatId || job.agentId === scope.chatId)
      return yield* issue("WrongScope")
    if (job.status !== status || job.turnId === null) return yield* issue("Unconfirmed")
    const { value = [], revision } = yield* storage.read(proofs)
    const matches = value.filter((item) => item.jobId === job.id)
    const [saved] = matches
    if (matches.length > 1 || (saved && !matchesJob(saved, scope, job)))
      return yield* issue("WrongScope")
    return { value, revision, saved, turnId: job.turnId }
  })

// A caller can read a stopped turn, but only the worktree client can record one.
export const handoff = Symbol("handoff")

const retirement = (storage: StorageClient, scope: AgentScope, job: AgentJob) =>
  Effect.gen(function* () {
    if (job.status !== "interrupted" && job.status !== "failed") return yield* issue("Unconfirmed")
    const { saved } = yield* lookup(storage, scope, job, job.status)
    if (saved?.retired !== true || !saved.status) return yield* issue("Unconfirmed")
    return { status: saved.status, turnId: saved.turnId, items: saved.items }
  })

const snapshot = (scope: AgentScope, job: AgentJob, turn: SessionTurn) => ({
  projectId: scope.projectId,
  parentId: job.parentId,
  jobId: job.id,
  agentId: job.agentId,
  turnId: turn.id,
  items: project(turn),
  retired: false,
})

const bind = (storage: StorageClient, scope: AgentScope, sessions: Sessions["Service"]) => {
  const capture = (job: AgentJob, observed?: SessionTurn) =>
    Effect.suspend(() => {
      let candidate: Proof | undefined
      return Effect.gen(function* () {
        const { value, revision, saved } = yield* lookup(storage, scope, job)
        if (saved) {
          if (candidate && !matchesLive(saved.items, candidate.items))
            return yield* issue("Unconfirmed")
          return { proof: saved, verify: !candidate && !saved.retired }
        }
        candidate ??= snapshot(scope, job, yield* agentResult(sessions, job, observed))
        yield* storage.compareAndSet(proofs, revision, [...value, candidate])
        return { proof: candidate, verify: false }
      }).pipe(Effect.retry(conflicts))
    })

  // The caller has already confirmed archival. Never request it or read a vanished thread.
  const retire = (job: AgentJob, expected?: Proof) =>
    Effect.gen(function* () {
      const { value, revision, saved } = yield* lookup(storage, scope, job, expected?.status)
      if (!saved || (expected && !Equal.equals(saved.items, expected.items)))
        return yield* issue("Unconfirmed")
      if (!saved.retired)
        yield* storage.compareAndSet(
          proofs,
          revision,
          value.with(value.indexOf(saved), { ...saved, retired: true }),
        )
    }).pipe(Effect.retry(conflicts))
  const reserve = (job: AgentJob, turn: SessionTurn) =>
    Effect.gen(function* () {
      const { status } = turn
      if (status !== "interrupted" && status !== "failed") return yield* issue("Unconfirmed")
      const { value, revision, saved, turnId } = yield* lookup(storage, scope, job, status)
      // One durable claim before archive, including across windows and lost replies.
      if (saved || turnId !== turn.id) return yield* issue("Unconfirmed")
      const proof: Proof = { ...snapshot(scope, job, turn), status }
      yield* storage.compareAndSet(proofs, revision, [...value, proof])
      return () => retire(job, proof)
    }).pipe(Effect.retry(conflicts))
  return { capture, retire, reserve }
}

const persistDeletions = (storage: StorageClient, scope: AgentScope, pending: Set<string>) =>
  Effect.gen(function* () {
    if (pending.size === 0) return
    const deleted = new Set(pending)
    const { value = [], revision } = yield* storage.read(proofs)
    const next = value.map((item) =>
      !item.retired &&
      item.projectId === scope.projectId &&
      item.parentId === scope.chatId &&
      deleted.has(item.agentId)
        ? { ...item, retired: true }
        : item,
    )
    if (next.some((item, index) => item !== value[index]))
      yield* storage.compareAndSet(proofs, revision, next)
    for (const id of deleted) pending.delete(id)
  }).pipe(Effect.retry(conflicts))

/**
 * Capture a completed job with result() before its thread disappears. Keep the scope open
 * to observe deletions. Call retire() only after confirming archival outside this service.
 * Both live and independent results contain just agent messages and commands without output.
 * retirement() reads a separate interrupted or failed outcome recorded by trees.finish().
 */
export function openAgentEvidence({ chatId, projectId }: AgentScope) {
  return Effect.gen(function* () {
    const scope = { chatId, projectId }
    const sessions = yield* Sessions
    const storage = yield* openStorage(scope)
    const evidence = bind(storage, scope, sessions)
    const mutex = yield* Semaphore.make(1)
    const pending = new Set<string>()
    const queue = yield* Queue.dropping<string>(1)
    const flush = persistDeletions(storage, scope, pending)
    const drain = mutex
      .withPermit(flush)
      .pipe(Effect.catch((error) => Effect.logWarning("Agent evidence storage failed", error.code)))
    // Drain even if the scope closes in the same tick as thread/deleted.
    yield* Effect.addFinalizer(() => drain)
    yield* sessions.onEvent((event) => {
      if (event.kind !== "deleted" || event.threadId === chatId || pending.has(event.threadId))
        return
      pending.add(event.threadId)
      Queue.offerUnsafe(queue, event.threadId)
    })
    yield* Queue.take(queue).pipe(Effect.andThen(drain), Effect.forever, Effect.forkScoped)
    const synchronized = <A, E>(work: Effect.Effect<A, E>) =>
      mutex.withPermit(flush.pipe(Effect.andThen(work)))
    const result = (job: AgentJob, observed?: SessionTurn): Action<SessionTurn> =>
      Effect.gen(function* () {
        const { proof, verify } = yield* synchronized(evidence.capture(job, observed))
        if (!verify) return restored(proof)
        const live = yield* Effect.result(agentResult(sessions, job, observed))
        if (live._tag === "Success") {
          if (!matchesLive(proof.items, project(live.success))) return yield* issue("Unconfirmed")
          return restored(proof)
        }
        // Deletion or retirement can race the live read. Only a durable marker permits reuse.
        const { saved } = yield* synchronized(lookup(storage, scope, job))
        if (saved?.retired !== true) return yield* live.failure
        if (!Equal.equals(saved.items, proof.items)) return yield* issue("Unconfirmed")
        return restored(saved)
      })
    return {
      result,
      retire: (job: AgentJob): Action<void> => synchronized(evidence.retire(job)),
      retirement: (job: AgentJob) => synchronized(retirement(storage, scope, job)),
      [handoff]: { ...scope, plugin: storage.plugin, reserve: evidence.reserve },
    }
  })
}
