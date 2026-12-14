import { PluginContext } from "@chatgpt-mod/runtime"
import { Effect, Equal, Queue, Semaphore } from "effect"

import type { AgentScope } from "../agents/agent-scope.ts"
import { openStorage, type StorageClient } from "../persistence/storage.ts"
import { Sessions } from "../sessions/sessions.ts"
import { type Lease, leases } from "./agent-workspace.ts"
import {
  type AcquiredWorktree,
  type AcquireOptions,
  finishWorker,
  management,
  optionsOf,
} from "./checkouts.ts"
import { ticketCopies } from "./ticket-copies.ts"
import { worktreeCommits } from "./worktree-commits.ts"
import {
  type CheckpointedChanges,
  type ParkedFiles,
  type SavedChangesView,
  type ShelvedChanges,
  type WorktreeFeature,
  Worktrees,
  worktreesAvailable,
  type WorktreeReply,
} from "./worktrees.ts"

type Host = Worktrees["Service"]["execute"]
type Ready = Extract<WorktreeReply, { _tag: "Ready" }>
type Integrated = Omit<Extract<WorktreeReply, { _tag: "Integrated" }>, "_tag">
const refused = (reason: string) => Effect.fail("Worktree · " + reason)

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

const ownerOf = (storage: StorageClient) => (key: string) =>
  storage.read(leases).pipe(
    Effect.map(({ value = [] }) => value.find((item) => item.key === key)?.agentId),
    Effect.mapError(() => "Worktree · Unconfirmed"),
  )

export interface AgentWorktrees {
  readonly available: Effect.Effect<boolean>
  /**
   * `bases` lists reviewed revisions that the first checkout of this key must contain.
   * The host ignores them once the key already has a branch.
   */
  readonly acquire: (
    agentId: string,
    key: string,
    options?: readonly string[] | AcquireOptions,
  ) => Effect.Effect<AcquiredWorktree, string>
  readonly check: (agentId: string, key: string) => Effect.Effect<Ready, string>
  readonly preflight: (
    agentId: string,
    key: string,
  ) => Effect.Effect<Ready & { readonly base: string; readonly origin: string }, string>
  readonly previewCommit: ReturnType<typeof worktreeCommits>["previewCommit"]
  readonly commit: ReturnType<typeof worktreeCommits>["commit"]
  readonly commitReceipt: ReturnType<typeof worktreeCommits>["commitReceipt"]
  readonly owner: (key: string) => Effect.Effect<string | undefined, string>
  readonly retained: Effect.Effect<readonly Lease[], string>
  /** Fast-forward the main checkout's branch to this key's revision. Never pushes. */
  readonly integrate: (key: string, revision: string) => Effect.Effect<Integrated, string>
  /**
   * Save the uncommitted changes of an agent at rest on a dedicated ref, then clean its copy.
   * Returns `null` when the copy was already clean. The lease stays with the agent.
   */
  readonly shelve: (agentId: string, key: string) => Effect.Effect<ShelvedChanges | null, string>
  /** Capabilities announced by the host. Methods below fail with `Worktree · Unsupported` without them. */
  readonly features: Effect.Effect<ReadonlySet<WorktreeFeature>>
  /** Save an at-rest agent's copy on its branch without removing its files. Needs `checkpoint`. */
  readonly checkpoint: (
    agentId: string,
    key: string,
  ) => Effect.Effect<CheckpointedChanges | null, string>
  /** Move files ignored by Git out of an at-rest agent's copy. Needs `park-ignored`. */
  readonly parkIgnored: (agentId: string, key: string) => Effect.Effect<ParkedFiles | null, string>
  /** Read-only view of a save of this key. Needs `saved-changes`. */
  readonly inspectSaved: (key: string, revision: string) => Effect.Effect<SavedChangesView, string>
  /** Every save of this key, for instance after a lost reply. Needs `saved-changes`. */
  readonly savedChanges: (key: string) => Effect.Effect<readonly ShelvedChanges[], string>
  /** Remove a save on explicit request. The ref must still name it. Needs `saved-changes`. */
  readonly dropSaved: (key: string, revision: string) => Effect.Effect<void, string>
  /** Archive a confirmed terminal child, then release only its clean checkout. */
  readonly finish: ReturnType<typeof finishWorker>
}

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
      acquire: (id: string, key: string, options?: readonly string[] | AcquireOptions) =>
        inspect(id, key, "Acquire", optionsOf(options)).pipe(Semaphore.withPermit(mutex)),
      check: (id, key) => inspect(id, key, "Check").pipe(Semaphore.withPermit(mutex)),
      preflight: (id, key) => inspect(id, key, "Preflight").pipe(Semaphore.withPermit(mutex)),
      ...worktreeCommits(scope, plugin, sessions, storage, execute, mutex),
      owner: ownerOf(storage),
      ...ticketCopies(execute, scope, plugin, sessions, storage, mutex),
      finish: finishWorker(scope, sessions, storage, inspect, releaseOne, mutex),
      retained,
    } satisfies AgentWorktrees
  })
