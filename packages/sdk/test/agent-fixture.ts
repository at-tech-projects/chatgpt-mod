import {
  openAgentJobs,
  PluginContext,
  Sessions,
  type SessionThread,
  type SessionTurn,
  Storage,
  SessionError,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

export const turn: SessionTurn = {
  id: "turn",
  rootTurnId: null,
  status: "inProgress",
  items: [],
  itemsView: "full",
  startedAt: null,
  completedAt: null,
  durationMs: null,
  error: null,
}

export const thread = (id: string): SessionThread => ({
  id,
  sessionId: `session-${id}`,
  parentThreadId: id === "parent" ? null : "parent",
  forkedFromId: null,
  projectId: "project",
  name: null,
  cwd: "/project",
  updatedAt: 1,
  model: null,
  reasoningEffort: null,
  agentRole: null,
  agentNickname: null,
  canAcceptDirectInput: true,
  ephemeral: false,
  historyMode: "legacy",
  preview: "",
  status: { type: "idle" },
  turns: [],
})

export const scope = { projectId: "project", chatId: "parent" }
export const fixture = (
  child: Partial<SessionThread> = {},
  lost = false,
  overrides: Partial<Sessions["Service"]> = {},
) => {
  const calls: string[] = []
  const storage = fakeStorage()
  const { service } = makeTestSessions({
    read: (id) => Effect.succeed(id === "parent" ? thread(id) : { ...thread(id), ...child }),
    startTurn: (id) => {
      calls.push(`send ${id}`)
      return lost
        ? Effect.fail(new SessionError({ reason: "unavailable", message: "offline" }))
        : Effect.succeed(turn)
    },
    steerTurn: (id, turnId) => {
      calls.push(`steer ${id} ${turnId}`)
      return Effect.succeed(turnId)
    },
    interruptTurn: (id, turnId) => {
      calls.push(`stop ${id} ${turnId}`)
      return Effect.void
    },
    listTurns: () =>
      Effect.succeed({
        data: [{ ...turn, status: "completed" as const }],
        nextCursor: null,
        backwardsCursor: null,
      }),
    ...overrides,
  })
  const open = () =>
    Effect.runSync(
      openAgentJobs(scope).pipe(
        Effect.provideService(Storage, storage),
        Effect.provideService(Sessions, service),
        Effect.provideService(PluginContext, {
          id: "demo",
          name: "Demo",
          publish: () => Effect.void,
        }),
      ),
    )
  return { calls, open }
}
