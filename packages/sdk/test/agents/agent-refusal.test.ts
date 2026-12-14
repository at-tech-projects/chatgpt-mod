import { expect, test } from "bun:test"

import {
  AGENT_PROVISION_PROMPT,
  openAgentJobs,
  PluginContext,
  PREVIOUS_AGENT_PROVISION_PROMPTS,
  Sessions,
  type SessionTurn,
  Storage,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { scope, thread, turn } from "../fixtures/agent-fixture.ts"

const input = { kind: "agent-dispatch", id: "dispatch" } as const
const call = {
  kind: "agent-call",
  id: "spawn",
  tool: "spawnAgent",
  status: "failed",
  senderThreadId: "parent",
  receiverThreadIds: [],
  agentsStates: {},
} as const

const scenario = (
  items: SessionTurn["items"],
  itemsView: SessionTurn["itemsView"] = "full",
  status: SessionTurn["status"] = "completed",
) =>
  Effect.gen(function* () {
    const history: SessionTurn[] = []
    const guarded = { status: "guarded", chatId: "parent", reason: "local" } as const
    const { service } = makeTestSessions({
      protection: () => Effect.succeed(guarded),
      createGuarded: () => Effect.succeed(guarded),
      read: (id) => Effect.succeed(thread(id)),
      listTurns: () => Effect.succeed({ data: history, nextCursor: null, backwardsCursor: null }),
      requestAgent: () =>
        Effect.sync(() => {
          const first = history.length === 0
          const next: SessionTurn = {
            ...turn,
            status: first ? status : "completed",
            error: first && status === "failed" ? "provider refused the request" : null,
            itemsView: history.length === 0 ? itemsView : "full",
            id: String(history.length),
            items:
              history.length === 0
                ? items
                : [input, { ...call, status: "completed", receiverThreadIds: ["child"] }],
          }
          history.unshift(next)
          return next
        }),
    })
    yield* service.requireDelegation(scope.chatId)
    yield* service.protection(scope.chatId)
    const jobs = yield* openAgentJobs(scope).pipe(
      Effect.provideService(Sessions, service),
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "demo",
        name: "Demo",
        publish: () => Effect.void,
      }),
    )
    return { jobs, history }
  })

// Receipts from older versions may still point to a turn sent with this prompt.
const historicalPrompt =
  'Call spawn_agent exactly once to create exactly one child with agent_type "default". Omit fork_context. ' +
  'Give the child this exact message: "Reply READY only. Do not use any tools or do any work." ' +
  "Use no other tools. End your turn immediately after creation. Do not wait for the child."

test("a guarded creation needs a known request and one distinct child, whatever the commentary", async () => {
  const created = { ...call, status: "completed", receiverThreadIds: ["child"] } as const
  const accepted: SessionTurn["items"][] = [
    [
      { kind: "reasoning", id: "r", summary: "" },
      input,
      { kind: "agent-activity", id: "a", activity: "started", agentPath: "/x", agentThreadId: "c" },
      created,
      { kind: "agent-message", id: "m", text: "Done" },
    ],
    [{ kind: "user-message", id: "u", text: AGENT_PROVISION_PROMPT }, created],
    [{ kind: "user-message", id: "u", text: historicalPrompt }, created],
    ...PREVIOUS_AGENT_PROVISION_PROMPTS.map((text): SessionTurn["items"] => [
      { kind: "user-message", id: "u", text },
      created,
    ]),
    // The guarded host can carry the request in the instructions of the turn alone.
    [created],
    [
      { kind: "reasoning", id: "r", summary: "" },
      created,
      { kind: "agent-message", id: "m", text: "" },
    ],
  ]
  await Effect.runPromise(
    Effect.scoped(
      Effect.forEach(accepted, (items) =>
        Effect.gen(function* () {
          const { jobs, history } = yield* scenario(items)
          expect((yield* jobs.spawnAgent("one")).id).toBe("child")
          expect(history).toHaveLength(1)
        }),
      ),
    ),
  )
  const unproven: [SessionTurn["items"], SessionTurn["itemsView"]][] = [
    [[input, created], "summary"],
    [[input, { ...created, receiverThreadIds: ["parent"] }], "full"],
    [[input, { ...created, receiverThreadIds: ["child", "other"] }], "full"],
    [[created, { ...created, id: "second" }], "full"],
    [[{ kind: "user-message", id: "u", text: "Crée un agent" }, created], "full"],
    [[{ kind: "user-message", id: "u", text: "codex_mod_dispatch" }, created], "full"],
  ]
  await Effect.runPromise(
    Effect.scoped(
      Effect.forEach(unproven, ([items, view]) =>
        Effect.gen(function* () {
          const { jobs, history } = yield* scenario(items, view)
          const retry = jobs.spawnAgent("one", { retryRefused: true })
          expect(yield* Effect.flip(retry)).toMatchObject({ reason: "Unconfirmed" })
          expect(yield* Effect.flip(retry)).toMatchObject({ reason: "Unconfirmed" })
          expect(history).toHaveLength(1)
        }),
      ),
    ),
  )
})

test("only explicit resumption can replace an empty failed guarded call, with one claim across windows", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, history } = yield* scenario([input, call])
        const submit = jobs.spawnAgent("one")
        expect(yield* Effect.flip(submit)).toMatchObject({ reason: "SpawnRefused" })
        expect(yield* Effect.flip(submit)).toMatchObject({ reason: "SpawnRefused" })
        expect(history).toHaveLength(1)
        const retry = jobs.spawnAgent("one", { retryRefused: true })
        yield* Effect.all([Effect.exit(retry), Effect.exit(retry)], { concurrency: "unbounded" })
        expect((yield* submit).id).toBe("child")
        expect(history).toHaveLength(2)
      }),
    ),
  )
})

test("a refusal with any ambiguity stays blocked even on manual retry", async () => {
  const cases: SessionTurn["items"][] = [
    [input, { ...call, receiverThreadIds: ["child"] }],
    [input, { ...call, senderThreadId: "other" }],
    [input, call, call],
    [
      input,
      call,
      {
        kind: "agent-activity",
        id: "a",
        activity: "started",
        agentPath: "/x",
        agentThreadId: "child",
      },
    ],
    [input, { ...call, agentsStates: { child: { status: "errored", message: null } } }],
  ]
  await Effect.runPromise(
    Effect.scoped(
      Effect.forEach(cases, (items) =>
        Effect.gen(function* () {
          const { jobs, history } = yield* scenario(items)
          const retry = jobs.spawnAgent("one", { retryRefused: true })
          expect(yield* Effect.flip(retry)).toMatchObject({ reason: "Unconfirmed" })
          expect(yield* Effect.flip(retry)).toMatchObject({ reason: "Unconfirmed" })
          expect(history).toHaveLength(1)
        }),
      ),
    ),
  )
})

test("a guarded turn without any tool call is not a refusal and is renewed without option", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const silent: SessionTurn["items"][] = [
          [input],
          [input, { kind: "reasoning", id: "r", summary: "" }],
          [input, { kind: "agent-message", id: "m", text: "partial" }],
          [input, { kind: "agent-message", id: "m", text: "Agent limit reached" }],
          // Without the tool output, the request leaves no item at all.
          [],
          [{ kind: "agent-message", id: "m", text: "Aucun agent créé." }],
        ]
        // A provider error and a model that declines both leave no recorded call.
        for (const [items, status] of silent.flatMap((content) => [
          [content, "failed"] as const,
          [content, "completed"] as const,
        ])) {
          const { jobs, history } = yield* scenario(items, "full", status)
          expect(yield* Effect.flip(jobs.spawnAgent("one"))).toMatchObject({
            reason: "DispatchFailed",
          })
          expect((yield* jobs.spawnAgent("one")).id).toBe("child")
          expect(history).toHaveLength(2)
        }
      }),
    ),
  )
  const outputs: SessionTurn["items"][] = [
    [input, call],
    [input, { ...call, status: "completed", receiverThreadIds: ["child"] }],
    [
      { kind: "user-message", id: "u", text: "Crée un agent" },
      { kind: "agent-message", id: "m", text: "no request" },
    ],
  ]
  await Effect.runPromise(
    Effect.scoped(
      Effect.forEach(outputs, (items) =>
        Effect.gen(function* () {
          const { jobs, history } = yield* scenario(items, "full", "failed")
          const retry = jobs.spawnAgent("one", { retryRefused: true })
          expect(yield* Effect.flip(retry)).toMatchObject({ reason: "Unconfirmed" })
          expect(yield* Effect.flip(retry)).toMatchObject({ reason: "Unconfirmed" })
          expect(history).toHaveLength(1)
        }),
      ),
    ),
  )
})

test("a refusal of a request carried by the turn alone is a confirmed refusal", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, history } = yield* scenario([call])
        expect(yield* Effect.flip(jobs.spawnAgent("one"))).toMatchObject({ reason: "SpawnRefused" })
        expect((yield* jobs.spawnAgent("one", { retryRefused: true })).id).toBe("child")
        expect(history).toHaveLength(2)
      }),
    ),
  )
})
