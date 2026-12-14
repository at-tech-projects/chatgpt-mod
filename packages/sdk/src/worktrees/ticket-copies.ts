import { Effect, Semaphore } from "effect"

import { type AgentScope, verifyAgent } from "../agents/agent-scope.ts"
import type { StorageClient } from "../persistence/storage.ts"
import type { Sessions } from "../sessions/sessions.ts"
import { leaseOf } from "./agent-workspace.ts"
import type { Worktrees } from "./worktrees.ts"

type Host = Worktrees["Service"]["execute"]
const refused = (reason: string) => Effect.fail("Worktree · " + reason)
const atRest = (status: string) => status === "idle" || status === "notLoaded"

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

// The child must stay at rest in the same session around the host operation.
const shelveWith =
  (
    host: Host,
    scope: AgentScope,
    plugin: string,
    sessions: Sessions["Service"],
    storage: StorageClient,
    mutex: Semaphore.Semaphore,
  ) =>
  (agentId: string, key: string) =>
    Effect.gen(function* () {
      const { agent, lease } = yield* verifyAgent(sessions, scope, agentId, storage)
      if (lease?.key !== key || !lease.binding || !atRest(agent.status.type))
        return yield* refused("Conflict")
      const result = yield* host({ _tag: "Shelve", ...scope, plugin, agentId, key })
      if (result._tag !== "Shelved")
        return yield* refused(result._tag === "Error" ? result.code : "Unconfirmed")
      const after = yield* verifyAgent(sessions, scope, agentId, storage)
      const same = yield* leaseOf(storage, agentId)
      if (
        after.agent.sessionId !== agent.sessionId ||
        !atRest(after.agent.status.type) ||
        same?.key !== key
      )
        return yield* refused("Unconfirmed")
      return result.saved
    }).pipe(
      Effect.mapError((error) => (typeof error === "string" ? error : "Worktree · Unconfirmed")),
      Semaphore.withPermit(mutex),
    )

/** Operations on a ticket copy that do not hand it to another agent. */
export const ticketCopies = (
  host: Host,
  scope: AgentScope,
  plugin: string,
  sessions: Sessions["Service"],
  storage: StorageClient,
  mutex: Semaphore.Semaphore,
) => ({
  integrate: integrateWith(host, scope, plugin, mutex),
  shelve: shelveWith(host, scope, plugin, sessions, storage, mutex),
})
