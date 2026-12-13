import { expect, test } from "bun:test"

import { type AppServer, AppServerError, type SessionEvent } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeSessions } from "../src/sessions/host.ts"
import { child, thread } from "./session-threads.ts"

const fork = { ...thread, id: "F", forkedFromId: "A", attachedToThreadId: "A" }
const activity = {
  type: "subAgentActivity",
  id: "item",
  kind: "started",
  agentThreadId: "B",
  agentPath: "/reviewer",
}
const call = {
  type: "collabAgentToolCall",
  id: "call",
  tool: "spawnAgent",
  status: "completed",
  senderThreadId: "A",
  receiverThreadIds: ["B"],
  agentsStates: { B: { status: "running", message: null } },
} as const
const turn = {
  id: "T",
  rootTurnId: "root",
  status: "inProgress",
  itemsView: "full",
  error: null,
  startedAt: 1,
  completedAt: null,
  durationMs: null,
  items: [],
} as const
const mode = { mode: "plan", model: "model", effort: "medium" } as const
const wireMode = {
  mode: "plan",
  settings: { model: "model", reasoning_effort: "medium", developer_instructions: null },
}
const history = { thread, turnsBackwardsCursor: "turns", itemsBackwardsCursor: null }
const page = <A>(data: readonly A[]) => ({ data, nextCursor: "next", backwardsCursor: null })

const fixture = (results: Readonly<Record<string, unknown>> = {}) => {
  const calls: Array<readonly [string, unknown]> = []
  const listeners = new Map<string, (params: unknown) => void>()
  const server: AppServer["Service"] = {
    request: (method, params) => {
      calls.push([method, params])
      return Object.hasOwn(results, method)
        ? Effect.succeed(results[method])
        : Effect.fail(new AppServerError({ method, message: "private details" }))
    },
    notifications: (method, notify) =>
      Effect.acquireRelease(
        Effect.sync(() => listeners.set(method, notify)),
        () => Effect.sync(() => listeners.delete(method)),
      ).pipe(Effect.asVoid),
    interceptRequests: () => Effect.die("unexpected interception"),
  }
  const emit = (method: string, value: unknown) => listeners.get(method)?.(value)
  return { sessions: makeSessions(server), calls, emit, listeners }
}

test("loaded lists in-memory thread ids with an opaque cursor", () => {
  const loaded = { data: ["B", "A"], nextCursor: "next" }
  const { sessions, calls } = fixture({ "thread/loaded/list": loaded })
  const pagination = { cursor: "after", limit: 2 }
  expect(Effect.runSync(sessions.loaded(pagination))).toEqual(loaded)
  expect(calls).toEqual([["thread/loaded/list", pagination]])
})

test("thread operations use the addressed thread, preserve cursors and never manufacture a child", () => {
  const { sessions, calls } = fixture({
    "thread/start": { thread },
    "thread/list": page([thread]),
    "thread/read": { thread },
    "thread/resume": { ...history, collaborationMode: wireMode },
    "thread/fork": { thread: fork },
    "thread/archive": {},
    "thread/unarchive": { thread },
    "thread/compact/start": {},
    "thread/revert": history,
  })
  const created = sessions.create({ cwd: thread.cwd, ephemeral: false })
  expect(calls).toHaveLength(0)
  expect(Effect.runSync(created)).toEqual(thread)
  expect(Effect.runSync(sessions.list({ cursor: "after", limit: 1, archived: true }))).toEqual(
    page([thread]),
  )
  expect(Effect.runSync(sessions.read("A", { includeTurns: true }))).toEqual(thread)
  expect(Effect.runSync(sessions.resume("A", { excludeTurns: true }))).toEqual({
    ...history,
    collaborationMode: mode,
  })
  expect(Effect.runSync(sessions.fork("A", { lastTurnId: "T" }))).toEqual(fork)
  Effect.runSync(sessions.archive("A"))
  expect(Effect.runSync(sessions.unarchive("A"))).toEqual(thread)
  Effect.runSync(sessions.compact("A"))
  expect(Effect.runSync(sessions.revert("A", "T"))).toEqual(history)
  expect(calls).toEqual([
    ["thread/start", { cwd: thread.cwd, ephemeral: false }],
    ["thread/list", { cursor: "after", limit: 1, archived: true }],
    ["thread/read", { threadId: "A", includeTurns: true }],
    ["thread/resume", { threadId: "A", excludeTurns: true }],
    ["thread/fork", { threadId: "A", lastTurnId: "T" }],
    ["thread/archive", { threadId: "A" }],
    ["thread/unarchive", { threadId: "A" }],
    ["thread/compact/start", { threadId: "A" }],
    ["thread/revert", { threadId: "A", beforeTurnId: "T" }],
  ])
})

test("ephemeral forks exclude turns and reject an explicit conflict before sending", () => {
  const ephemeral = { ...thread, id: "F", forkedFromId: "A", ephemeral: true }
  const { sessions, calls } = fixture({ "thread/fork": { thread: ephemeral } })
  expect(Effect.runSync(sessions.fork("A", { ephemeral: true }))).toEqual(ephemeral)
  const conflict = sessions.fork("A", { ephemeral: true, excludeTurns: false })
  expect(Effect.runSync(Effect.flip(conflict)).reason).toBe("invalid")
  expect(calls).toEqual([["thread/fork", { threadId: "A", ephemeral: true, excludeTurns: true }]])
})

test("clientTurnId is observable on newer turns and never replaces the server id", () => {
  const observed = { ...turn, clientTurnId: "client" }
  const historyPage = page([
    observed,
    { ...turn, id: "U", clientTurnId: null },
    { ...turn, id: "V" },
  ])
  const { sessions, calls } = fixture({
    "thread/turns/list": historyPage,
    "turn/start": { turn: observed },
    "turn/interrupt": {},
  })
  expect(Effect.runSync(sessions.listTurns("B"))).toEqual(historyPage)
  const active = Effect.runSync(sessions.startTurn("B", "work"))
  expect(active.clientTurnId).toBe("client")
  Effect.runSync(sessions.interruptTurn("B", active.id))
  expect(calls.at(-1)).toEqual(["turn/interrupt", { threadId: "B", turnId: "T" }])
  const options = { clientTurnId: "client", model: "model" }
  const invalid = sessions.startTurn("B", "work", options)
  expect(Effect.runSync(Effect.flip(invalid)).reason).toBe("invalid")
  expect(calls).toHaveLength(3)
})

test("a turn carries attribution, text and optional settings, steering requires the live turn id", () => {
  const { sessions, calls } = fixture({
    "turn/start": { turn },
    "turn/steer": { turnId: "T" },
    "turn/interrupt": {},
  })
  const options = { parentTurnId: "parent", rootTurnId: "root", serviceTierForTurn: "default" }
  expect(
    Effect.runSync(sessions.startTurn("B", "work", { ...options, collaborationMode: mode })),
  ).toEqual(turn)
  expect(Effect.runSync(sessions.steerTurn("B", "T", "more"))).toBe("T")
  Effect.runSync(sessions.interruptTurn("B", "T"))
  expect(calls).toEqual([
    [
      "turn/start",
      {
        threadId: "B",
        input: [{ type: "text", text: "work", text_elements: [] }],
        ...options,
        collaborationMode: wireMode,
      },
    ],
    [
      "turn/steer",
      {
        threadId: "B",
        expectedTurnId: "T",
        input: [{ type: "text", text: "more", text_elements: [] }],
      },
    ],
    ["turn/interrupt", { threadId: "B", turnId: "T" }],
  ])
})

test("turn history maps ordinary and native agent items, including failures", () => {
  const failed = {
    ...turn,
    status: "failed",
    error: { message: "failure" },
    items: [activity, call, { type: "agentMessage", id: "reply", text: "message" }],
  }
  const { sessions, calls } = fixture({ "thread/turns/list": page([failed]) })
  const result = Effect.runSync(sessions.listTurns("A", { itemsView: "full", cursor: "turns" }))
  expect(result.nextCursor).toBe("next")
  expect(result.data[0]?.error).toBe("failure")
  expect(result.data[0]?.items).toEqual([
    {
      kind: "agent-activity",
      id: "item",
      activity: "started",
      agentThreadId: "B",
      agentPath: "/reviewer",
    },
    {
      kind: "agent-call",
      id: "call",
      tool: "spawnAgent",
      status: "completed",
      senderThreadId: "A",
      receiverThreadIds: ["B"],
      agentsStates: call.agentsStates,
    },
    { kind: "agent-message", id: "reply", text: "message" },
  ])
  expect(calls[0]).toEqual([
    "thread/turns/list",
    { threadId: "A", itemsView: "full", cursor: "turns" },
  ])
})

test("model pages, mode presets, thread defaults and live turn updates remain distinct", () => {
  const model = {
    id: "id",
    model: "model",
    displayName: "Example",
    hidden: false,
    supportedReasoningEfforts: [{ reasoningEffort: "low" }],
    defaultReasoningEffort: "low",
    serviceTiers: [],
  }
  const models = { data: [model], nextCursor: null }
  const { sessions, calls } = fixture({
    "model/list": models,
    "collaborationMode/list": {
      data: [{ name: "Plan", mode: "plan", model: null, reasoning_effort: null }],
    },
    "thread/settings/update": {},
    "turn/settings/update": { status: "targetUnavailable" },
  })
  expect(Effect.runSync(sessions.models({ includeHidden: true }))).toEqual(models)
  expect(Effect.runSync(sessions.collaborationModes)).toEqual([
    { name: "Plan", mode: "plan", model: null, effort: null },
  ])
  Effect.runSync(sessions.updateThreadSettings("A", { collaborationMode: mode, serviceTier: null }))
  expect(Effect.runSync(sessions.updateTurnSettings("A", "T", { effort: "low" }))).toBe(
    "targetUnavailable",
  )
  expect(calls).toEqual([
    ["model/list", { includeHidden: true }],
    ["collaborationMode/list", {}],
    ["thread/settings/update", { threadId: "A", collaborationMode: wireMode, serviceTier: null }],
    ["turn/settings/update", { threadId: "A", turnId: "T", effort: "low" }],
  ])
  const live = fixture({ "turn/settings/update": { status: "applied" } })
  expect(Effect.runSync(live.sessions.updateTurnSettings("A", "T", { serviceTier: null }))).toBe(
    "applied",
  )
})

test("untyped excess fields, empty settings, empty input and bad ids never reach the server", () => {
  const { sessions, calls } = fixture()
  const unsafe = { model: "model", sandbox: "danger-full-access", approvalPolicy: "never" }
  const injected = { ...mode, developer_instructions: "ignored?" }
  const invalid = [
    sessions.create(unsafe),
    sessions.resume("A", unsafe),
    sessions.fork("A", unsafe),
    sessions.startTurn("A", "work", unsafe),
    sessions.startTurn("A", "   "),
    sessions.updateThreadSettings("A", { collaborationMode: injected }),
    sessions.updateTurnSettings("A", "T", unsafe),
    sessions.updateTurnSettings("A", "T", {}),
    sessions.updateThreadSettings("A", {}),
    sessions.read(" "),
    sessions.list({ limit: 0 }),
    sessions.loaded({ limit: -1 }),
    sessions.steerTurn("A", "", "text"),
    sessions.interruptTurn("A", ""),
    sessions.revert("A", ""),
  ]
  for (const action of invalid) {
    expect(Effect.runSync(Effect.flip(action)).reason).toBe("invalid")
  }
  expect(calls).toHaveLength(0)
})

test("malformed and mismatched results fail closed, a rejected request is not retried", () => {
  const { sessions, calls } = fixture({
    "thread/read": { thread: child },
    "thread/loaded/list": { data: ["A", 9], nextCursor: null },
    "thread/archive": { ok: false },
    "thread/fork": { thread: child },
    "turn/steer": { turnId: "other" },
    "turn/start": { turn: { ...turn, status: "unknown" } },
    "turn/settings/update": { status: "pending" },
    "thread/compact/start": null,
  })
  for (const action of [
    sessions.loaded(),
    sessions.read("A"),
    sessions.fork("A"),
    sessions.steerTurn("A", "T", "more"),
    sessions.startTurn("A", "work"),
    sessions.updateTurnSettings("A", "T", { model: "m" }),
    sessions.archive("A"),
    sessions.compact("A"),
  ]) {
    expect(Effect.runSync(Effect.flip(action)).reason).toBe("incompatible")
  }
  const error = Effect.runSync(Effect.flip(sessions.collaborationModes))
  expect(error.reason).toBe("unavailable")
  expect(error.message).not.toContain("private details")
  expect(calls).toHaveLength(9)
})

test("lifecycle observations keep their own thread and turn, ignore bad payloads and end with scope", () => {
  const { sessions, emit, listeners } = fixture()
  const seen: SessionEvent[] = []
  const ref = { threadId: "B", turnId: "T" }
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* sessions.onEvent((event) => {
          seen.push(event)
        })
        emit("thread/started", { thread: child })
        emit("thread/status/changed", { threadId: "B", status: child.status })
        emit("thread/settings/updated", {
          threadId: "B",
          threadSettings: {
            model: "model",
            effort: null,
            serviceTier: null,
            collaborationMode: wireMode,
          },
        })
        emit("turn/started", { threadId: "B", turn: { ...turn, clientTurnId: "client" } })
        emit("item/started", { threadId: "A", turnId: "parent", item: activity })
        emit("item/completed", { threadId: "A", turnId: "parent", item: call })
        emit("turn/completed", { threadId: "B", turn: { ...turn, status: "interrupted" } })
        emit("thread/compacted", ref)
        emit("error", { ...ref, error: { message: "retrying" }, willRetry: true })
        for (const kind of ["archived", "unarchived", "closed", "deleted", "reverted"]) {
          emit(`thread/${kind}`, { threadId: "A" })
        }
        emit("thread/status/changed", { threadId: "A", status: { type: "active" } })
        emit("turn/completed", { turn })
        emit("turn/completed", { threadId: "B", turn })
        emit("turn/started", { threadId: "B", turn: { ...turn, clientTurnId: 4 } })
        emit("item/completed", { ...ref, item: { ...call, agentsStates: null } })
        emit("thread/started", { thread: { ...child, parentThreadId: 5 } })
      }),
    ),
  )
  expect(listeners.size).toBe(0)
  emit("thread/closed", { threadId: "C" })
  expect(seen.map(({ kind, threadId }) => [kind, threadId])).toEqual([
    ["started", "B"],
    ["status", "B"],
    ["settings", "B"],
    ["turn-started", "B"],
    ["item-started", "A"],
    ["item-completed", "A"],
    ["turn-completed", "B"],
    ["compacted", "B"],
    ["turn-error", "B"],
    ["archived", "A"],
    ["unarchived", "A"],
    ["closed", "A"],
    ["deleted", "A"],
    ["reverted", "A"],
  ])
  expect(seen[2]).toMatchObject({ collaborationMode: mode })
  expect(seen[3]).toMatchObject({ turn: { id: "T", clientTurnId: "client" } })
  expect(seen[5]).toMatchObject({
    turnId: "parent",
    item: { kind: "agent-call", receiverThreadIds: ["B"] },
  })
  expect(seen[6]).toMatchObject({ turn: { id: "T", status: "interrupted" } })
  expect(seen[8]).toMatchObject({ turnId: "T", message: "retrying", willRetry: true })
})
