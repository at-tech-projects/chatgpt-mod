import { expect, test } from "bun:test"

import { openAgentJobs, PluginContext, Sessions, type SessionTurn, Storage } from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { scope, thread, turn } from "./agent-fixture.ts"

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

const scenario = (items: SessionTurn["items"]) =>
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
          const next: SessionTurn = {
            ...turn,
            status: "completed",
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
    [input, { kind: "agent-message", id: "m", text: "Agent limit reached" }],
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
