import { expect, test } from "bun:test"

import {
  AGENT_PROVISION_PROMPT,
  openAgentJobs,
  PluginContext,
  SessionError,
  Sessions,
  type SessionProtection,
  type SessionThread,
  type SessionTurn,
  Storage,
  withSessionProtection,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { fixture, scope, thread, turn } from "../fixtures/agent-fixture.ts"

const input = { kind: "user-message", id: "request", text: AGENT_PROVISION_PROMPT } as const
const spawn = {
  kind: "agent-call",
  id: "call",
  tool: "spawnAgent",
  status: "completed",
  senderThreadId: "parent",
  receiverThreadIds: ["child"],
  agentsStates: {},
} as const
const success: SessionTurn = { ...turn, status: "completed", items: [input, spawn] }

const scenario = (record = success, child: Partial<SessionThread> = {}) => {
  const requests: string[] = []
  const setup = fixture(child, false, {
    requestAgent: (id) =>
      Effect.sync(() => {
        requests.push(id)
        return turn
      }),
    listTurns: (id) => {
      expect(id).toBe("parent")
      return Effect.succeed({
        data: [{ ...success, id: "newer" }, record],
        nextCursor: null,
        backwardsCursor: null,
      })
    },
  })
  return { ...setup, requests }
}

test("a single native spawn receipt survives competing windows and only its child receives work", async () => {
  const { open, calls, requests } = scenario()
  await Effect.runPromise(
    Effect.forEach([open(), open()], (j) => Effect.exit(j.spawnAgent("one")), {
      concurrency: "unbounded",
    }),
  )
  const jobs = open()
  const child = await Effect.runPromise(jobs.spawnAgent("one"))
  expect(requests).toEqual(["parent"])
  expect(child.id).toBe("child")
  expect(calls).toEqual([])
  await Effect.runPromise(jobs.dispatch("work", child.id, "private goal"))
  expect(calls).toEqual(["send child"])
})

test("text, unrelated activities, other tools or multiple recipients never count as a spawn", async () => {
  const cases: SessionTurn["items"][] = [
    [input, { kind: "agent-message", id: "m", text: "I created a child" }],
    [
      input,
      {
        kind: "agent-activity",
        id: "a",
        activity: "started",
        agentThreadId: "child",
        agentPath: "/child",
      },
    ],
    [input, { ...spawn, senderThreadId: "other" }],
    [input, { ...spawn, status: "failed" }],
    [input, { ...spawn, tool: "sendInput" }],
    [input, { ...spawn, receiverThreadIds: ["a", "b"] }],
    [input, { ...spawn, receiverThreadIds: ["parent"] }],
    [{ kind: "agent-dispatch", id: "dispatch" }, spawn],
    [input, spawn, spawn],
    [input, spawn, { kind: "other", id: "tool", type: "unexpected" }],
    [{ ...input, text: "wrong" }, spawn],
  ]
  await Promise.all(
    cases.map(async (items) => {
      const { open, calls } = scenario({ ...success, items })
      expect(await Effect.runPromise(Effect.flip(open().spawnAgent("create")))).toMatchObject({
        reason: "Unconfirmed",
      })
      expect(calls).toEqual([])
    }),
  )
})

test("a reported child must belong to this parent and accept direct input", async () => {
  await Promise.all(
    [
      { parentThreadId: "other" },
      { forkedFromId: "parent" },
      { attachedToThreadId: "other" },
      { projectId: "elsewhere" },
      { canAcceptDirectInput: false },
    ].map(async (child) => {
      const { open, calls } = scenario(success, child)
      expect((await Effect.runPromise(Effect.flip(open().spawnAgent("one"))))._tag).toBe(
        "AgentJobError",
      )
      expect(calls).toEqual([])
    }),
  )
})

test("a lost response never resends the provisioning prompt, even on reload", async () => {
  let sent = 0
  const { open } = fixture({}, false, {
    requestAgent: () => {
      sent++
      return Effect.fail(new SessionError({ reason: "unavailable", message: "lost reply" }))
    },
  })
  const attempt = () => Effect.runPromise(Effect.flip(open().spawnAgent("one")))
  expect(await attempt()).toMatchObject({ reason: "Unconfirmed" })
  expect(await attempt()).toMatchObject({ reason: "Unconfirmed" })
  expect(sent).toBe(1)
})

test("a busy parent cannot provision or dispatch another job", async () => {
  const { open, calls } = fixture({}, false, {
    read: (id) =>
      Effect.succeed(
        id === "parent"
          ? { ...thread(id), status: { type: "active", activeFlags: [] } }
          : thread(id),
      ),
  })
  const jobs = open()
  for (const result of [
    await Effect.runPromise(Effect.flip(jobs.spawnAgent("one"))),
    await Effect.runPromise(Effect.flip(jobs.dispatch("two", "child", "work"))),
  ]) {
    expect(result).toMatchObject({ reason: "Unavailable" })
  }
  expect(calls).toEqual([])
})

test("a first turn may precede its history, only the read is retried", async () => {
  let sent = 0
  let reads = 0
  const { open } = fixture({}, false, {
    requestAgent: () => {
      sent++
      return Effect.succeed(turn)
    },
    listTurns: (id, options) => {
      reads++
      if (id === "parent" && reads === 1)
        return Effect.fail(new SessionError({ reason: "unavailable", message: "history pending" }))
      if (id === "child") expect(options?.itemsView).toBe("full")
      return Effect.succeed({ data: [success], nextCursor: null, backwardsCursor: null })
    },
  })
  const jobs = open()
  const child = await Effect.runPromise(jobs.spawnAgent("first"))
  expect(sent).toBe(1)
  expect(reads).toBe(2)
  await Effect.runPromise(jobs.dispatch("one", child.id, "child only"))
  expect((await Effect.runPromise(jobs.reconcile("one"))).status).toBe("completed")
})

const openWith = (service: Sessions["Service"], storage: Storage["Service"]) =>
  openAgentJobs(scope).pipe(
    Effect.provideService(Sessions, service),
    Effect.provideService(Storage, storage),
    Effect.provideService(PluginContext, { id: "demo", name: "Demo", publish: () => Effect.void }),
  )

const native = (storage = fakeStorage()) => {
  const calls: string[] = []
  const state: {
    protected: boolean
    lost: boolean
    childId: string
    child: Partial<SessionThread>
  } = { protected: true, lost: false, childId: "child", child: {} }
  const { service } = makeTestSessions({
    read: (id) => Effect.succeed(id === "parent" ? thread(id) : { ...thread(id), ...state.child }),
    protection: (chatId) =>
      Effect.succeed<SessionProtection>({
        status: state.protected ? "protected" : "blocked",
        chatId,
        reason: "",
      }),
    spawnChild: (id) => {
      calls.push("native " + id)
      return state.lost
        ? Effect.fail(new SessionError({ reason: "unavailable", message: "lost reply" }))
        : Effect.succeed(state.childId)
    },
    requestAgent: (id) => {
      calls.push("prompt " + id)
      return Effect.succeed(turn)
    },
    listTurns: (id) => {
      calls.push("turns " + id)
      return Effect.succeed({ data: [success], nextCursor: null, backwardsCursor: null })
    },
    startTurn: (id) => {
      calls.push("work " + id)
      return Effect.succeed(turn)
    },
  })
  const open = openWith({ ...service }, storage)
  const strict = Effect.gen(function* () {
    yield* service.requireDelegation(scope.chatId)
    yield* service.protection(scope.chatId)
    return yield* open
  })
  return { service, state, calls, strict, open }
}

test("strict creation records a native child across windows and dispatches only to that child", async () => {
  const storage = fakeStorage()
  const a = native(storage)
  const b = native(storage)
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const first = yield* a.strict
        const second = yield* b.strict
        yield* Effect.forEach([first, second], (jobs) => Effect.exit(jobs.spawnAgent("same")), {
          concurrency: "unbounded",
        })
        const child = yield* second.spawnAgent("same")
        expect(child.id).toBe("child")
        expect([...a.calls, ...b.calls]).toEqual(["native parent"])
        yield* second.dispatch("task", child.id, "private goal")
        expect(b.calls.at(-1)).toBe("work child")
      }),
    ),
  )
  const back = native(storage)
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const jobs = yield* back.strict
        expect((yield* jobs.spawnAgent("same")).id).toBe("child")
        back.state.child = { parentThreadId: "different" }
        expect(yield* Effect.flip(jobs.spawnAgent("same"))).toMatchObject({ reason: "WrongScope" })
        expect(back.calls).toEqual([])
      }),
    ),
  )
})

test("an uncertain native operation is never retried, even when only turn provisioning remains", async () => {
  const storage = fakeStorage()
  const f = native(storage)
  f.state.lost = true
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const jobs = yield* f.strict
        expect(yield* Effect.flip(jobs.spawnAgent("lost"))).toMatchObject({ reason: "Unconfirmed" })
        f.state.lost = false
        yield* Effect.flip(jobs.spawnAgent("lost"))
        expect(f.calls).toEqual(["native parent"])
      }),
    ),
  )
  const { service } = makeTestSessions({
    requestAgent: () => Effect.die("unexpected fallback"),
    read: (id) => Effect.succeed(thread(id)),
  })
  const back = await Effect.runPromise(openWith(service, storage))
  expect(await Effect.runPromise(Effect.flip(back.spawnAgent("lost")))).toMatchObject({
    reason: "Unconfirmed",
  })
})

test("native replies require a distinct direct child in this project, idle and accepting work", async () => {
  const invalid: Partial<SessionThread>[] = [
    { parentThreadId: "another" },
    { forkedFromId: "parent" },
    { attachedToThreadId: "parent" },
    { projectId: "outside" },
    { canAcceptDirectInput: false },
    { status: { type: "notLoaded" } },
    { status: { type: "active", activeFlags: [] } },
    { id: "unexpected" },
  ]
  const f = native()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const jobs = yield* f.strict
        for (const [i, child] of invalid.entries()) {
          f.state.child = child
          const request = jobs.spawnAgent("wrong-" + String(i))
          yield* Effect.flip(request)
          yield* Effect.flip(request)
        }
        f.state.child = {}
        for (const [i, id] of ["parent", "", " child "].entries()) {
          f.state.childId = id
          const request = jobs.spawnAgent("id-" + String(i))
          yield* Effect.flip(request)
          yield* Effect.flip(request)
        }
        expect(f.calls).toHaveLength(invalid.length + 3)
        expect(f.calls.every((call) => call === "native parent")).toBe(true)
      }),
    ),
  )
})

test("protection or storage refusal never reaches a parent turn or native mutation", async () => {
  const f = native()
  const full = native(fakeStorage({ quotaBytes: 1 }))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const ordinary = yield* f.open
        yield* Effect.flip(ordinary.spawnAgent("no-lock"))
        const jobs = yield* f.strict
        f.state.protected = false
        yield* Effect.flip(jobs.spawnAgent("revoked"))
        const unavailable = yield* full.strict
        expect(yield* Effect.flip(unavailable.spawnAgent("full"))).toMatchObject({
          code: "QuotaExceeded",
        })
        expect([...f.calls, ...full.calls]).toEqual([])
      }),
    ),
  )
})

test("ordinary reservations keep their turn protocol even on a native-capable host", async () => {
  const f = native()
  f.state.protected = false
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* f.service.requireDelegation("parent")
        const jobs = yield* f.open
        expect((yield* jobs.spawnAgent("ordinary")).id).toBe("child")
        f.state.protected = true
        yield* f.service.protection("parent")
        yield* Effect.flip(jobs.spawnAgent("ordinary"))
        expect(f.calls).toEqual(["prompt parent", "turns parent"])
      }),
    ),
  )
})

test("a protected host exposing only the public session methods cannot fall back to a prompt", async () => {
  const { service } = makeTestSessions({
    protection: (chatId) => Effect.succeed({ status: "protected", chatId, reason: "" }),
    requestAgent: () => Effect.die("unexpected prompt"),
    read: (id) => Effect.succeed(thread(id)),
  })
  for (const key of Object.getOwnPropertySymbols(service)) Reflect.deleteProperty(service, key)
  const jobs = await Effect.runPromise(openWith(service, fakeStorage()))
  expect(await Effect.runPromise(Effect.flip(jobs.spawnAgent("plain")))).toMatchObject({
    reason: "invalid",
  })
})

test("a real strict reservation has no provisioning prompt when native support is missing", async () => {
  const service = withSessionProtection({
    ...makeTestSessions().service,
    protection: (chatId) => Effect.succeed({ status: "protected", chatId, reason: "" }),
    requestAgent: () => Effect.die("unexpected prompt"),
    read: (id) => Effect.succeed(thread(id)),
  })
  expect(service.spawnChild).toBeUndefined()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        yield* service.protection("parent")
        const jobs = yield* openWith(service, fakeStorage())
        yield* Effect.flip(service.requestAgent("parent"))
        yield* Effect.flip(jobs.spawnAgent("strict"))
      }),
    ),
  )
})

test("a revoked proof between route selection and the native operation blocks both protocols", async () => {
  let allowed = true
  const { service } = makeTestSessions({
    protection: (chatId) =>
      Effect.succeed({ chatId, status: allowed ? "protected" : "blocked", reason: "" }),
    read: (id) => {
      allowed = false
      return Effect.succeed(thread(id))
    },
    requestAgent: () => Effect.die("unexpected prompt"),
    spawnChild: () => Effect.die("unprotected native call"),
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        yield* service.protection("parent")
        const jobs = yield* openWith(service, fakeStorage())
        expect(yield* Effect.flip(jobs.spawnAgent("revoked"))).toMatchObject({
          reason: "Unconfirmed",
        })
      }),
    ),
  )
})
