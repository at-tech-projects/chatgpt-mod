import { Effect, Semaphore } from "effect"

import { archiveWorker, type Handoff } from "../agents/agent-handoff.ts"
import { type AgentScope, verifyAgent } from "../agents/agent-scope.ts"
import type { StorageClient } from "../persistence/storage.ts"
import type { Sessions } from "../sessions/sessions.ts"
import { type Lease, leases, remember } from "./agent-workspace.ts"
import { requireFeature } from "./ticket-copies.ts"
import type { RestoredChanges, Worktrees, WorktreeReply } from "./worktrees.ts"

type Host = Worktrees["Service"]["execute"]
const refused = (reason: string) => Effect.fail("Worktree · " + reason)
const failure = (result: Exclude<WorktreeReply, Ready>) =>
  refused(result._tag === "Error" ? result.code : "Unconfirmed")

type Ready = Extract<WorktreeReply, { _tag: "Ready" }>
export type Operation = "Acquire" | "Check" | "Preflight"

/** Options of `acquire`. A plain array still means `bases`. */
export interface AcquireOptions {
  /** Reviewed revisions that the first checkout of this key must contain. */
  readonly bases?: readonly string[]
  /** A save of the same key that the host brings into the new checkout. Needs `restore`. */
  readonly restore?: string
}

/** A checkout bound to its agent. `origin` is its head before any restore. */
export type AcquiredWorktree = Ready & {
  readonly base: string
  readonly origin: string
  readonly restored?: RestoredChanges
}

const isList = (value: readonly string[] | AcquireOptions): value is readonly string[] =>
  Array.isArray(value)
export const optionsOf = (value: readonly string[] | AcquireOptions | undefined): AcquireOptions =>
  value === undefined ? {} : isList(value) ? { bases: value } : value

const requestFor = (
  scope: AgentScope,
  plugin: string,
  agentId: string,
  key: string,
  operation: Operation,
  { bases = [], restore }: AcquireOptions,
) => {
  const target = { ...scope, plugin, agentId, key }
  if (operation !== "Acquire") return { ...target, _tag: operation }
  return {
    ...target,
    _tag: operation,
    ...(bases.length > 0 && { bases }),
    ...(restore !== undefined && { restore }),
  }
}

const claim = (storage: StorageClient, agentId: string, key: string) =>
  Effect.gen(function* () {
    const { value = [], revision } = yield* storage.read(leases)
    const previous = value.find((item) => item.agentId === agentId)
    if (previous) {
      if (previous.deleting || previous.key !== key) return yield* refused("Conflict")
      return
    }
    if (value.some((item) => item.key === key)) return yield* refused("Conflict")
    yield* storage.compareAndSet(leases, revision, [
      ...value,
      { agentId, key, deleting: false, reason: "" },
    ])
  })

const validate = (storage: StorageClient, agentId: string, key: string) =>
  Effect.gen(function* () {
    const { value = [] } = yield* storage.read(leases)
    const matches = value.filter((item) => item.agentId === agentId || item.key === key)
    const [lease] = matches
    if (matches.length !== 1 || lease?.agentId !== agentId || lease.key !== key || lease.deleting)
      return yield* refused("Conflict")
    return lease
  })

// The agent must now run in this checkout, in the same session, under the same parent.
const sameAgent = (
  sessions: Sessions["Service"],
  scope: AgentScope,
  storage: StorageClient,
  agentId: string,
  sessionId: string,
  cwd: string,
) =>
  verifyAgent(sessions, scope, agentId, storage, cwd).pipe(
    Effect.flatMap((verified) =>
      verified.agent.cwd !== cwd ||
      verified.parent.cwd === cwd ||
      verified.agent.sessionId !== sessionId
        ? refused("WrongScope")
        : Effect.void,
    ),
  )

/** Acquire, check or preflight a checkout bound to one agent. */
export const management = (
  storage: StorageClient,
  host: Host,
  scope: AgentScope,
  plugin: string,
  sessions: Sessions["Service"],
) => {
  // A restore needs a host that announces it. No request leaves otherwise.
  const restoring = ({ restore }: AcquireOptions) =>
    restore === undefined ? Effect.void : requireFeature(host, scope, plugin, "restore")
  const inspect = (
    agentId: string,
    key: string,
    operation: Operation,
    options: AcquireOptions = {},
  ): Effect.Effect<AcquiredWorktree, string> =>
    Effect.gen(function* () {
      const acquire = operation === "Acquire"
      yield* restoring(acquire ? options : {})
      const { parent, agent } = yield* verifyAgent(sessions, scope, agentId, storage)
      const { bindWorktree } = sessions
      if (!bindWorktree) return yield* refused("Unavailable")
      if (acquire && agent.status.type !== "idle") return yield* refused("Conflict")
      if (acquire) yield* claim(storage, agentId, key)
      const lease = yield* validate(storage, agentId, key)
      if (!acquire && !lease.binding) return yield* refused("Unconfirmed")
      const result = yield* host(requestFor(scope, plugin, agentId, key, operation, options))
      if (result._tag !== "Ready") return yield* failure(result)
      if (result.cwd === parent.cwd) return yield* refused("Conflict")
      if (!lease.binding) yield* bindWorktree(agentId, result.cwd)
      yield* sameAgent(sessions, scope, storage, agentId, agent.sessionId, result.cwd)
      const binding = yield* remember(storage, agentId, key, result, result.restored?.from)
      return { ...result, ...binding }
    }).pipe(
      Effect.mapError((error) =>
        typeof error === "string"
          ? error
          : error._tag === "AgentJobError"
            ? "Worktree · " + error.reason
            : "Worktree · Unconfirmed",
      ),
    )
  return inspect
}

/** Archive a confirmed terminal child, then release only its clean checkout. */
export const finishWorker =
  <E>(
    scope: AgentScope,
    sessions: Sessions["Service"],
    storage: StorageClient,
    inspect: ReturnType<typeof management>,
    releaseOne: (agentId: string, expected: Lease) => Effect.Effect<boolean, E>,
    mutex: Semaphore.Semaphore,
  ): Handoff =>
  (job, key, evidence) =>
    Effect.gen(function* () {
      yield* inspect(job.agentId, key, "Preflight")
      const lease = yield* archiveWorker(scope, sessions, storage, job, key, evidence)
      yield* releaseOne(job.agentId, lease).pipe(
        Effect.mapError((error) => (typeof error === "string" ? error : "Worktree · Unconfirmed")),
      )
    }).pipe(Semaphore.withPermit(mutex))
