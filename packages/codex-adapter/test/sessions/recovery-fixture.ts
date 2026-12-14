import { expect } from "bun:test"

import {
  AGENT_PROVISION_PROMPT,
  openStorage,
  PluginContext,
  type SessionTurn,
  Storage,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { provisionAgent } from "../../src/sessions/coordination-dispatch.ts"
import { withGuardRecovery } from "../../src/sessions/guard-recovery.ts"
import { thread } from "./threads.ts"

export const workModel = "gpt-6.3-astra"
export const coordinationModel = "gpt-5.6-luna"
export const saved = {
  id: thread.id,
  cwd: thread.cwd,
  dispatch: { turnId: "T", workModel, coordinationModel },
}
type Item = SessionTurn["items"][number]
export const request: Item = { kind: "agent-dispatch", id: "D" }
export const created: Extract<Item, { kind: "agent-call" }> = {
  kind: "agent-call",
  id: "C",
  tool: "spawnAgent",
  status: "completed",
  senderThreadId: thread.id,
  receiverThreadIds: ["B"],
  agentsStates: {},
}
export const turn: SessionTurn = {
  id: "T",
  rootTurnId: null,
  status: "completed",
  error: null,
  startedAt: 1,
  completedAt: 2,
  durationMs: 1000,
  itemsView: "full",
  items: [request, created],
}
export const withCall = (change: Partial<typeof created>): SessionTurn => ({
  ...turn,
  items: [request, { ...created, ...change }],
})
export const prompt: Item = { kind: "user-message", id: "U", text: AGENT_PROVISION_PROMPT }
export const commentary: Item[] = [
  { kind: "reasoning", id: "R", summary: "" },
  { kind: "agent-activity", id: "A", activity: "started", agentThreadId: "B", agentPath: "/b" },
  { kind: "agent-message", id: "M", text: "Done" },
]
export const fixture = () => {
  const parent = { ...thread, sessionId: thread.id, model: coordinationModel }
  const state = { cold: true, guarded: true, last: turn, updates: [] as unknown[] }
  const proof = () =>
    Effect.succeed({ chatId: parent.id, status: "guarded" as const, reason: "test" })
  const read = () =>
    Effect.succeed(state.cold ? { ...parent, status: { type: "notLoaded" as const } } : parent)
  const { service } = makeTestSessions({
    read,
    createGuarded: proof,
    resumeGuarded: () => {
      state.cold = false
      return proof()
    },
    protection: () =>
      !state.cold && state.guarded
        ? proof()
        : Effect.succeed({ chatId: parent.id, status: "blocked", reason: "lost" }),
    listTurns: (id, query) => {
      expect(id).toBe(parent.id)
      expect(query).toEqual({ sortDirection: "desc", limit: 1, itemsView: "full" })
      return Effect.succeed({ data: [state.last], nextCursor: "older", backwardsCursor: null })
    },
    updateThreadSettings: (id, patch) =>
      Effect.sync(() => {
        state.updates.push([id, patch])
      }),
    requestAgent: provisionAgent(
      {
        // The dispatch closes its request with thread/settings/update.
        request: (method) =>
          Effect.succeed(
            method === "model/list"
              ? {
                  data: [{ model: coordinationModel, hidden: false, multiAgentVersion: "v1" }],
                  nextCursor: null,
                }
              : {},
          ),
        notifications: () => Effect.void,
        interceptRequests: () => Effect.die("unexpected"),
      },
      read,
      () => Effect.succeed(turn),
      () => Effect.succeed(true),
    ),
  })
  return { service, state, parent }
}

export const privateStorage = () =>
  Effect.runSync(
    openStorage({ projectId: "codex-adapter", chatId: null }).pipe(
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "adapter",
        name: "test",
        publish: () => Effect.void,
      }),
    ),
  )

export const provisioned = () => {
  const storage = privateStorage()
  const first = fixture()
  first.state.cold = false
  first.parent.model = workModel
  const sessions = withGuardRecovery(first.service, storage)
  if (!sessions.createGuarded) throw new Error("Missing guard")
  expect(Effect.runSync(sessions.createGuarded("source")).status).toBe("guarded")
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* sessions.requireDelegation(thread.id)
        yield* sessions.protection(thread.id)
        yield* sessions.requestAgent(thread.id)
      }),
    ),
  )
  return storage
}
