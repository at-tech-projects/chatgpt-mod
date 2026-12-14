import { PluginContext } from "@chatgpt-mod/runtime"
import { Effect, Equal, Queue, Semaphore } from "effect"

import { archiveWorker, type Handoff } from "../agents/agent-handoff.ts"
import { type AgentScope, verifyAgent } from "../agents/agent-scope.ts"
import { openStorage, type StorageClient } from "../persistence/storage.ts"
import { Sessions } from "../sessions/sessions.ts"
import { type Lease, leases, remember } from "./agent-workspace.ts"
import { worktreeCommits } from "./worktree-commits.ts"
import { Worktrees, worktreesAvailable, type WorktreeReply } from "./worktrees.ts"

type Host = Worktrees["Service"]["execute"]
type Ready = Extract<WorktreeReply, { _tag: "Ready" }>
type Integrated = Omit<Extract<WorktreeReply, { _tag: "Integrated" }>, "_tag">
const refused = (reason: string) => Effect.fail("Worktree · " + reason)

const failure = (result: Exclude<WorktreeReply, Ready>) =>
  refused(result._tag === "Error" ? result.code : "Unconfirmed")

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

const report = (onError: ((reason: string) => void) | undefined, error: unknown) => {
  const reason = typeof error === "string" ? error : "Worktree · Unconfirmed"
  return onError
    ? Effect.sync(() => {
        onError(reason)
      })
    : Effect.logWarning(reason)
}

const release =
  (storage: StorageClient, host: Host, scope: AgentScope, plugin: string) =>
  (agentId: string, expected?: Lease) =>
    Effect.gen(function* () {
      const { value = [], revision } = yield* storage.read(leases)
      const item = value.find((entry) => entry.agentId === agentId)
      if (expected && !Equal.equals(expected, item)) return yield* refused("Conflict")
      if (!item) return false
      if (!item.deleting) {
        yield* storage.compareAndSet(
          leases,
          revision,
          value.with(value.indexOf(item), { ...item, deleting: true }),
        )
      }
      const result = yield* host({ ...scope, plugin, agentId, key: item.key, _tag: "Release" })
      const reason = result._tag === "Error" ? result.code : "Unconfirmed"
      yield* storage.transaction(leases, (current = []) =>
        current.flatMap((entry) => {
          if (entry.agentId !== agentId || entry.key !== item.key || !entry.deleting) return [entry]
          return result._tag === "Released" ? [] : [{ ...entry, reason }]
        }),
      )
      if (result._tag !== "Released") return yield* refused(reason)
      return true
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

const ownerOf = (storage: StorageClient) => (key: string) =>
  storage.read(leases).pipe(
    Effect.map(({ value = [] }) => value.find((item) => item.key === key)?.agentId),
    Effect.mapError(() => "Worktree · Unconfirmed"),
  )

// Integration is bound to the plugin, project, parent and key. No agent has to remain.
const integrateWith =
  (host: Host, scope: AgentScope, plugin: string, mutex: Semaphore.Semaphore) =>
  (key: string, revision: string) =>
    host({ _tag: "Integrate", ...scope, plugin, key, revision }).pipe(
      Effect.flatMap((result) =>
        result._tag === "Integrated"
          ? Effect.succeed({ branch: result.branch, head: result.head })
          : refused(result._tag === "Error" ? result.code : "Unconfirmed"),
      ),
      Semaphore.withPermit(mutex),
    )

type Operation = "Acquire" | "Check" | "Preflight"
const requestFor = (
  scope: AgentScope,
  plugin: string,
  agentId: string,
  key: string,
  operation: Operation,
  bases: readonly string[],
) => {
  const target = { ...scope, plugin, agentId, key }
  if (operation !== "Acquire" || bases.length === 0) return { ...target, _tag: operation }
  return { ...target, _tag: operation, bases }
}

const management = (
  storage: StorageClient,
  host: Host,
  scope: AgentScope,
  plugin: string,
  sessions: Sessions["Service"],
) => {
  const inspect = (
    agentId: string,
    key: string,
    operation: Operation,
    bases: readonly string[] = [],
  ) =>
    Effect.gen(function* () {
      const acquire = operation === "Acquire"
      const { parent, agent } = yield* verifyAgent(sessions, scope, agentId, storage)
      if (!sessions.bindWorktree) return yield* refused("Unavailable")
      if (acquire) {
        if (agent.status.type !== "idle") return yield* refused("Conflict")
        yield* claim(storage, agentId, key)
      }
      const lease = yield* validate(storage, agentId, key)
      if (!acquire && !lease.binding) return yield* refused("Unconfirmed")
      const result = yield* host(requestFor(scope, plugin, agentId, key, operation, bases))
      if (result._tag !== "Ready") return yield* failure(result)
      if (result.cwd === parent.cwd) return yield* refused("Conflict")
      if (!lease.binding) yield* sessions.bindWorktree(agentId, result.cwd)
      const verified = yield* verifyAgent(sessions, scope, agentId, storage, result.cwd)
      if (
        verified.agent.cwd !== result.cwd ||
        verified.parent.cwd === result.cwd ||
        verified.agent.sessionId !== agent.sessionId
      )
        return yield* refused("WrongScope")
      const base = yield* remember(storage, agentId, key, result)
      return { ...result, base }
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

export interface AgentWorktrees {
  readonly available: Effect.Effect<boolean>
  /**
   * `bases` lists reviewed revisions that the first checkout of this key must contain.
   * The host ignores them once the key already has a branch.
   */
  readonly acquire: (
    agentId: string,
    key: string,
    bases?: readonly string[],
  ) => Effect.Effect<Ready, string>
  readonly check: (agentId: string, key: string) => Effect.Effect<Ready, string>
  readonly preflight: (
    agentId: string,
    key: string,
  ) => Effect.Effect<Ready & { readonly base: string }, string>
  readonly previewCommit: ReturnType<typeof worktreeCommits>["previewCommit"]
  readonly commit: ReturnType<typeof worktreeCommits>["commit"]
  readonly commitReceipt: ReturnType<typeof worktreeCommits>["commitReceipt"]
  readonly owner: (key: string) => Effect.Effect<string | undefined, string>
  readonly retained: Effect.Effect<readonly Lease[], string>
  /** Fast-forward the main checkout's branch to this key's revision. Never pushes. */
  readonly integrate: (key: string, revision: string) => Effect.Effect<Integrated, string>
  /** Archive a confirmed terminal child, then release only its clean checkout. */
  readonly finish: Handoff
}

const finishWorker =
  (
    scope: AgentScope,
    sessions: Sessions["Service"],
    storage: StorageClient,
    inspect: ReturnType<typeof management>,
    releaseOne: ReturnType<typeof release>,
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

const pendingReleases = (storage: StorageClient) =>
  storage.read(leases).pipe(
    Effect.map(({ value = [] }) => value.filter((item) => item.deleting)),
    Effect.mapError(() => "Worktree · Unconfirmed"),
  )

/** Watch the exact parent scope. A closed thread may simply have been unloaded. */
export const openAgentWorktrees = (
  scope: AgentScope,
  onError?: (reason: string) => void,
  onReleased?: (agentId: string) => void,
) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const available = worktreesAvailable(scope.projectId, scope.chatId).pipe(
      Effect.provideContext(yield* Effect.context<Worktrees | PluginContext>()),
    )
    const { execute } = yield* Worktrees
    const plugin = (yield* PluginContext).id
    const storage = yield* openStorage(scope)
    const mutex = yield* Semaphore.make(1)
    const queue = yield* Queue.unbounded<string>()
    const releaseOne = release(storage, execute, scope, plugin)
    const inspect = management(storage, execute, scope, plugin, sessions)
    const retained = pendingReleases(storage)
    yield* sessions.onEvent((event) => {
      if (event.kind === "deleted") Queue.offerUnsafe(queue, event.threadId)
    })
    for (const entry of yield* retained) Queue.offerUnsafe(queue, entry.agentId)
    yield* Queue.take(queue).pipe(
      Effect.flatMap((id) =>
        releaseOne(id).pipe(
          Semaphore.withPermit(mutex),
          Effect.tap((done) =>
            Effect.sync(() => {
              if (done) onReleased?.(id)
            }),
          ),
        ),
      ),
      Effect.catch((error) => report(onError, error)),
      Effect.forever,
      Effect.forkScoped,
    )
    return {
      available,
      acquire: (id: string, key: string, bases?: readonly string[]) =>
        inspect(id, key, "Acquire", bases).pipe(Semaphore.withPermit(mutex)),
      check: (id, key) => inspect(id, key, "Check").pipe(Semaphore.withPermit(mutex)),
      preflight: (id, key) => inspect(id, key, "Preflight").pipe(Semaphore.withPermit(mutex)),
      ...worktreeCommits(scope, plugin, sessions, storage, execute, mutex),
      owner: ownerOf(storage),
      integrate: integrateWith(execute, scope, plugin, mutex),
      finish: finishWorker(scope, sessions, storage, inspect, releaseOne, mutex),
      retained,
    } satisfies AgentWorktrees
  })
