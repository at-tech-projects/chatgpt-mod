import { Effect, Schema } from "effect"

import type { StorageClient } from "../persistence/storage.ts"
import { sessionAtRest } from "../sessions/active-turn.ts"
import type { Sessions, SessionThread } from "../sessions/sessions.ts"
import { leaseOf } from "../worktrees/agent-workspace.ts"

export interface AgentScope {
  readonly projectId: string
  readonly chatId: string
}

export const Id = Schema.NonEmptyString.check(Schema.isTrimmed())

export class AgentJobError extends Schema.TaggedError<
  AgentJobError,
  { readonly brand: unique symbol }
>()("AgentJobError", {
  reason: Schema.Literals([
    "WrongScope",
    "Unavailable",
    "Unconfirmed",
    "SpawnRefused",
    "DispatchFailed",
    "NotRunning",
    "InvalidInput",
  ]),
}) {}

export const issue = (reason: AgentJobError["reason"]) => new AgentJobError({ reason })

const directChild = (scope: AgentScope, agentId: string, agent: SessionThread) =>
  agent.id === agentId &&
  agent.parentThreadId === scope.chatId &&
  agent.forkedFromId === null &&
  (agent.attachedToThreadId === undefined || agent.attachedToThreadId === null)

export const matchesAgent = (scope: AgentScope, id: string, child: SessionThread, cwd?: string) =>
  directChild(scope, id, child) &&
  (cwd === undefined
    ? (child.projectId ?? child.cwd) === scope.projectId
    : child.cwd === cwd && (child.projectId ?? scope.projectId) === scope.projectId)

const validIds = (scope: AgentScope, id: string) =>
  scope.chatId !== id &&
  Schema.is(Id)(scope.chatId) &&
  Schema.is(Id)(id) &&
  scope.projectId.trim() !== ""

const sameProject = (thread: SessionThread, scope: AgentScope) =>
  thread.id === scope.chatId && (thread.projectId ?? thread.cwd) === scope.projectId

export const verifyAgent = (
  server: Sessions["Service"],
  scope: AgentScope,
  agentId: string,
  storage?: StorageClient,
  expectedCwd?: string,
) =>
  Effect.gen(function* () {
    if (!validIds(scope, agentId)) return yield* issue("WrongScope")
    const parent = yield* server.read(scope.chatId)
    if (!sameProject(parent, scope)) return yield* issue("WrongScope")
    const agent = yield* server.read(agentId)
    const lease = storage
      ? yield* leaseOf(storage, agentId).pipe(Effect.mapError(() => issue("Unconfirmed")))
      : undefined
    const cwd = lease?.binding?.cwd ?? expectedCwd
    if (!matchesAgent(scope, agentId, agent, cwd) || lease?.deleting === true)
      return yield* issue("WrongScope")
    return { parent, agent, cwd, lease }
  })

export const readyPair = (parent: SessionThread, agent: SessionThread) =>
  sessionAtRest(parent.status) &&
  agent.status.type === "idle" &&
  agent.canAcceptDirectInput === true
