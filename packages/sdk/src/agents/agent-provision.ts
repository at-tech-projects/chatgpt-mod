import { createdChild } from "@chatgpt-mod/shared"
import { Effect, Schedule, Schema } from "effect"

import { defineStore, type StorageClient } from "../persistence/storage.ts"
import { findSessionTurn, provisional } from "../sessions/active-turn.ts"
import type { AgentRequestOptions } from "../sessions/guard-options.ts"
import {
  AGENT_PROVISION_PROMPT,
  PREVIOUS_AGENT_PROVISION_PROMPTS,
} from "../sessions/provision-prompt.ts"
import { provisionRoute } from "../sessions/session-protection.ts"
import type { Sessions, SessionTurn } from "../sessions/sessions.ts"
import { rootAgentScope } from "./agent-queries.ts"
import { type AgentScope, Id, issue, readyPair, verifyAgent } from "./agent-scope.ts"

// One claim per request, including across upgrades. Old coordination receipts stay readable.
const Receipt = Schema.Union([
  Schema.Struct({ parentId: Id, turnId: Schema.NullOr(Id) }),
  Schema.TaggedStruct("Native", { parentId: Id, childId: Schema.NullOr(Id) }),
])

// Only history may contain the older prompts. Never send them to the guarded route.
const recognizedPrompts = new Set([
  AGENT_PROVISION_PROMPT,
  ...PREVIOUS_AGENT_PROVISION_PROMPTS,
  'Call spawn_agent exactly once to create exactly one child with agent_type "default". Omit fork_context. ' +
    'Give the child this exact message: "Reply READY only. Do not use any tools or do any work." ' +
    "Use no other tools. End your turn immediately after creation. Do not wait for the child.",
])

const matchesDispatch = (input: SessionTurn["items"][number], guarded: boolean) =>
  (guarded && input.kind === "agent-dispatch") ||
  (input.kind === "user-message" && recognizedPrompts.has(input.text))

// A guarded host can carry the request in the instructions of the turn alone, without any
// input item. Only the turn returned by requestAgent is read here, and a user turn always
// holds its message, so an ordinary turn never counts as a request.
const implicitRequest = (turn: SessionTurn, guarded: boolean) =>
  guarded && turn.items.every(({ kind }) => kind !== "user-message" && kind !== "agent-dispatch")
const carried: SessionTurn["items"][number] = { kind: "agent-dispatch", id: "" }

// A failed dispatch is definitive only when the full turn has no sign of a child.
// Unlike a creation, any agent activity makes the refusal ambiguous.
const refused = (parentId: string, turn: SessionTurn, implicit: boolean) => {
  const actions = turn.items.filter(({ kind }) => kind !== "reasoning" && kind !== "agent-message")
  const steps = implicit ? [carried, ...actions] : actions
  const [input, call] = steps
  return (
    turn.error === null &&
    steps.length === 2 &&
    input?.kind === "agent-dispatch" &&
    call?.kind === "agent-call" &&
    call.tool === "spawnAgent" &&
    call.senderThreadId === parentId &&
    call.status === "failed" &&
    call.receiverThreadIds.length === 0 &&
    Object.keys(call.agentsStates).length === 0
  )
}

// Codex records a spawn_agent call as soon as it runs. A finished turn holding only the
// request, reasoning or text created no child, whether the provider failed or the model declined.
const failedWithoutTool = (turn: SessionTurn, guarded: boolean) =>
  (turn.status === "failed" || turn.status === "completed") &&
  turn.itemsView === "full" &&
  (implicitRequest(turn, guarded) || turn.items.some((item) => matchesDispatch(item, guarded))) &&
  turn.items.every(
    (item) =>
      matchesDispatch(item, guarded) || item.kind === "reasoning" || item.kind === "agent-message",
  )

const confirmedChild = (parentId: string, turn: SessionTurn, guarded: boolean) => {
  if (failedWithoutTool(turn, guarded)) return Effect.fail(issue("DispatchFailed"))
  if (turn.status !== "completed" || turn.itemsView !== "full")
    return Effect.fail(issue("Unconfirmed"))
  const implicit = implicitRequest(turn, guarded)
  if (guarded && refused(parentId, turn, implicit)) return Effect.fail(issue("SpawnRefused"))
  // Neither a new list entry nor assistant text proves which child this request created.
  const id = createdChild(
    turn.items,
    parentId,
    (input) => matchesDispatch(input, guarded),
    implicit,
  )
  return id === null ? Effect.fail(issue("Unconfirmed")) : Effect.succeed(id)
}

const pending = (turn: SessionTurn) => turn.status === "inProgress" || provisional(turn, false)

const createdId = (
  server: Sessions["Service"],
  scope: AgentScope,
  turnId: string,
  guarded: boolean,
) =>
  Effect.gen(function* () {
    // On the first turn the server can report "no rollout" until it saves the history.
    const root = yield* server.read(scope.chatId)
    if (
      root.id !== scope.chatId ||
      root.parentThreadId !== null ||
      (root.projectId ?? root.cwd) !== scope.projectId
    )
      return yield* issue("WrongScope")
    if (root.status.type === "active") return null
    const turn = yield* findSessionTurn(server, scope.chatId, turnId).pipe(
      Effect.catchIf(
        (error) => error.reason === "unavailable",
        () => Effect.succeed(null),
      ),
    )
    if (turn === null || pending(turn)) return null
    return yield* confirmedChild(scope.chatId, turn, guarded)
  })

const child = (
  server: Sessions["Service"],
  storage: StorageClient,
  scope: AgentScope,
  id: string,
) =>
  Effect.gen(function* () {
    const { parent, agent } = yield* verifyAgent(server, scope, id, storage)
    if (parent.parentThreadId !== null) return yield* issue("WrongScope")
    if (parent.status.type === "active" || agent.status.type === "active") return null
    if (!readyPair(parent, agent)) return yield* issue("Unavailable")
    return agent
  })

const observe = (
  server: Sessions["Service"],
  storage: StorageClient,
  scope: AgentScope,
  turnId: string,
  guarded: boolean,
) =>
  Effect.gen(function* () {
    const id = yield* createdId(server, scope, turnId, guarded)
    if (id === null) return null
    return yield* child(server, storage, scope, id)
  }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced("400 millis"),
      until: (agent) => agent !== null,
    }),
    Effect.timeoutOrElse({
      duration: "60 seconds",
      orElse: () => Effect.fail(issue("Unconfirmed")),
    }),
    Effect.filterOrFail(
      (agent) => agent !== null,
      () => issue("Unconfirmed"),
    ),
  )

const nativeChild = (
  server: Sessions["Service"],
  storage: StorageClient,
  scope: AgentScope,
  id: string,
) =>
  child(server, storage, scope, id).pipe(
    Effect.filterOrFail(
      (agent) => agent !== null,
      () => issue("Unavailable"),
    ),
  )

const replay = (
  server: Sessions["Service"],
  storage: StorageClient,
  scope: AgentScope,
  mode: "native" | "turn" | "guarded",
  receipt: typeof Receipt.Type,
  retryRefused: boolean,
) =>
  Effect.gen(function* () {
    if (receipt.parentId !== scope.chatId) return yield* issue("WrongScope")
    if ("childId" in receipt) {
      if (mode !== "native" || receipt.childId === null) return yield* issue("Unconfirmed")
      return yield* nativeChild(server, storage, scope, receipt.childId)
    }
    if (mode === "native" || receipt.turnId === null) return yield* issue("Unconfirmed")
    // Renewing is safe after a confirmed refusal or a turn that failed before any output.
    return yield* observe(server, storage, scope, receipt.turnId, mode === "guarded").pipe(
      Effect.catchIf(
        (error) =>
          error.reason === "DispatchFailed" || (retryRefused && error.reason === "SpawnRefused"),
        () => Effect.succeed(null),
      ),
    )
  })

export interface SpawnOptions {
  /** Renew after a confirmed refusal. A failure before any output is always renewed. */
  readonly retryRefused?: boolean
  /** Coordination model of a guarded root. Without it, the host chooses. */
  readonly coordinationModel?: AgentRequestOptions["coordinationModel"]
}

/** Reserve the selected operation before sending. Never switch protocols on an uncertain result. */
export const spawnAgent = (
  server: Sessions["Service"],
  storage: StorageClient,
  scope: AgentScope,
  requestId: string,
  { retryRefused = false, coordinationModel }: SpawnOptions = {},
) => {
  const parentId = scope.chatId
  const options = coordinationModel === undefined ? undefined : { coordinationModel }
  const route = provisionRoute(server, parentId)
  return Effect.gen(function* () {
    if (!Schema.is(Id)(requestId)) return yield* issue("InvalidInput")
    const store = defineStore(`agent-spawn/${requestId}`, 1, Receipt)
    const { value, revision: previous } = yield* storage.read(store)
    const mode = yield* route
    if (value !== undefined) {
      const existing = yield* replay(server, storage, scope, mode, value, retryRefused)
      if (existing !== null) return existing
    }
    const spawn = mode === "native" ? server.spawnChild?.(parentId) : undefined
    const current = yield* rootAgentScope(server, parentId)
    if (current.projectId !== scope.projectId) return yield* issue("WrongScope")
    if (mode === "native") {
      if (!spawn) return yield* issue("Unavailable")
      const claim = { _tag: "Native", parentId, childId: null } as const
      const revision = yield* storage.compareAndSet(store, 0, claim)
      const childId = yield* spawn.pipe(Effect.mapError(() => issue("Unconfirmed")))
      if (!Schema.is(Id)(childId) || childId === parentId) return yield* issue("WrongScope")
      yield* storage.compareAndSet(store, revision, { ...claim, childId })
      return yield* nativeChild(server, storage, scope, childId)
    }
    const revision = yield* storage.compareAndSet(store, previous, { parentId, turnId: null })
    const turn = yield* server
      .requestAgent(parentId, options)
      .pipe(
        Effect.mapError((error) =>
          issue(error.reason === "invalid" ? "InvalidInput" : "Unconfirmed"),
        ),
      )
    yield* storage.compareAndSet(store, revision, { parentId, turnId: turn.id })
    return yield* observe(server, storage, scope, turn.id, mode === "guarded")
  })
}
