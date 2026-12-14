import { Effect, Schema, Semaphore } from "effect"

import { type AgentScope, verifyAgent } from "../agents/agent-scope.ts"
import type { StorageClient } from "../persistence/storage.ts"
import type { Sessions } from "../sessions/sessions.ts"
import { leaseOf, rebase } from "./agent-workspace.ts"
import {
  type CheckpointedChanges,
  type ParkedFiles,
  type SavedChangesView,
  type ShelvedChanges,
  WorktreeFeature,
  type WorktreeReply,
  type Worktrees,
} from "./worktrees.ts"

type Host = Worktrees["Service"]["execute"]
type Reply<T extends WorktreeReply["_tag"]> = Extract<WorktreeReply, { _tag: T }>
const refused = (reason: string) => Effect.fail("Worktree · " + reason)
// No turn runs. A provider failure leaves the child in systemError: exactly when its files must be
// saved before another attempt.
const atRest = (status: string) =>
  status === "idle" || status === "notLoaded" || status === "systemError"
const failure = (result: WorktreeReply) =>
  refused(result._tag === "Error" ? result.code : "Unconfirmed")
const known = Schema.is(WorktreeFeature)
const is =
  <T extends WorktreeReply["_tag"]>(tag: T) =>
  (reply: WorktreeReply): reply is Reply<T> =>
    reply._tag === tag

/**
 * Capabilities announced by the host. An older host announces none. Built lazily: the request
 * only leaves when a caller runs the effect, never when the service is assembled.
 */
const featuresOf = (host: Host, scope: AgentScope, plugin: string) =>
  Effect.suspend(() => host({ _tag: "Capabilities", ...scope, plugin })).pipe(
    Effect.map((reply) =>
      reply._tag === "Capabilities"
        ? new Set<WorktreeFeature>(reply.features.filter(known))
        : new Set<WorktreeFeature>(),
    ),
  )

/** Refuse locally, without any request, when the host does not announce the feature. */
export const requireFeature = (
  host: Host,
  scope: AgentScope,
  plugin: string,
  feature: WorktreeFeature,
) =>
  featuresOf(host, scope, plugin).pipe(
    Effect.flatMap((features) => (features.has(feature) ? Effect.void : refused("Unsupported"))),
  )

// Integration is bound to the plugin, project, parent and key. No agent has to remain.
const integrateWith =
  (host: Host, scope: AgentScope, plugin: string, mutex: Semaphore.Semaphore) =>
  (key: string, revision: string) =>
    host({ _tag: "Integrate", ...scope, plugin, key, revision }).pipe(
      Effect.flatMap((result) =>
        result._tag === "Integrated"
          ? Effect.succeed({ branch: result.branch, head: result.head })
          : failure(result),
      ),
      Semaphore.withPermit(mutex),
    )

interface Context {
  readonly host: Host
  readonly scope: AgentScope
  readonly plugin: string
  readonly sessions: Sessions["Service"]
  readonly storage: StorageClient
  readonly mutex: Semaphore.Semaphore
}

// The child must stay at rest in the same session around the host operation.
const atRestWith =
  <T extends WorktreeReply["_tag"]>(
    context: Context,
    operation: "Shelve" | "Checkpoint" | "ParkIgnored",
    answer: T,
  ) =>
  (agentId: string, key: string) =>
    Effect.gen(function* () {
      const { host, scope, plugin, sessions, storage } = context
      const { agent, lease } = yield* verifyAgent(sessions, scope, agentId, storage)
      if (lease?.key !== key || !lease.binding || !atRest(agent.status.type))
        return yield* refused("Conflict")
      const result = yield* host({ _tag: operation, ...scope, plugin, agentId, key })
      if (!is(answer)(result)) return yield* failure(result)
      const after = yield* verifyAgent(sessions, scope, agentId, storage)
      const same = yield* leaseOf(storage, agentId)
      if (
        after.agent.sessionId !== agent.sessionId ||
        !atRest(after.agent.status.type) ||
        same?.key !== key
      )
        return yield* refused("Unconfirmed")
      return result
    }).pipe(
      Effect.mapError((error) => (typeof error === "string" ? error : "Worktree · Unconfirmed")),
      Semaphore.withPermit(context.mutex),
    )

const checkpointWith = (context: Context) => {
  const send = atRestWith(context, "Checkpoint", "Checkpointed")
  return (agentId: string, key: string): Effect.Effect<CheckpointedChanges | null, string> =>
    Effect.gen(function* () {
      yield* requireFeature(context.host, context.scope, context.plugin, "checkpoint")
      const { _tag: _, ...result } = yield* send(agentId, key)
      if (result.saved === null) return null
      // Later commits of this agent start from the head the host recorded.
      yield* rebase(context.storage, agentId, key, result.head).pipe(
        Effect.mapError(() => "Worktree · Unconfirmed"),
      )
      return result
    })
}

const parkWith = (context: Context) => {
  const send = atRestWith(context, "ParkIgnored", "Parked")
  return (agentId: string, key: string): Effect.Effect<ParkedFiles | null, string> =>
    requireFeature(context.host, context.scope, context.plugin, "park-ignored").pipe(
      Effect.andThen(send(agentId, key)),
      Effect.map((result) => result.parked),
    )
}

// Saves belong to the key. Reading or dropping them needs no agent.
const savedWith = ({ host, scope, plugin, mutex }: Context) => {
  const keyed = <T extends WorktreeReply["_tag"], A>(
    run: Effect.Effect<WorktreeReply>,
    tag: T,
    pick: (reply: Reply<T>) => A,
  ) =>
    requireFeature(host, scope, plugin, "saved-changes").pipe(
      Effect.andThen(run),
      Effect.flatMap((reply) => (is(tag)(reply) ? Effect.succeed(pick(reply)) : failure(reply))),
      Semaphore.withPermit(mutex),
    )
  return {
    inspectSaved: (key: string, revision: string): Effect.Effect<SavedChangesView, string> =>
      keyed(
        host({ _tag: "InspectSaved", ...scope, plugin, key, revision }),
        "SavedChanges",
        (reply) => {
          const { _tag: _, ...view } = reply
          return view
        },
      ),
    savedChanges: (key: string): Effect.Effect<readonly ShelvedChanges[], string> =>
      keyed(
        host({ _tag: "ListSaved", ...scope, plugin, key }),
        "SavedList",
        (reply) => reply.entries,
      ),
    dropSaved: (key: string, revision: string): Effect.Effect<void, string> =>
      keyed(
        host({ _tag: "DropSaved", ...scope, plugin, key, revision }),
        "Dropped",
        () => null,
      ).pipe(Effect.asVoid),
  }
}

/** Operations on a ticket copy that do not hand it to another agent. */
export const ticketCopies = (
  host: Host,
  scope: AgentScope,
  plugin: string,
  sessions: Sessions["Service"],
  storage: StorageClient,
  mutex: Semaphore.Semaphore,
) => {
  const context = { host, scope, plugin, sessions, storage, mutex }
  const shelve = atRestWith(context, "Shelve", "Shelved")
  return {
    features: featuresOf(host, scope, plugin),
    integrate: integrateWith(host, scope, plugin, mutex),
    shelve: (agentId: string, key: string): Effect.Effect<ShelvedChanges | null, string> =>
      shelve(agentId, key).pipe(Effect.map((result) => result.saved)),
    checkpoint: checkpointWith(context),
    parkIgnored: parkWith(context),
    ...savedWith(context),
  }
}
