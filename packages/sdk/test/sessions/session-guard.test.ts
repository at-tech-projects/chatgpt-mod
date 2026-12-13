import { expect, test } from "bun:test"

import { AGENT_PROVISION_PROMPT, type SessionTurn } from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { fixture, turn } from "../fixtures/agent-fixture.ts"

test("provisioning reads a transient interruption twice without repeating the request", async () => {
  let sends = 0
  let reads = 0
  const persisted: SessionTurn = {
    ...turn,
    status: "completed",
    items: [
      { kind: "user-message", id: "u", text: AGENT_PROVISION_PROMPT },
      {
        kind: "agent-call",
        id: "a",
        tool: "spawnAgent",
        senderThreadId: "parent",
        receiverThreadIds: ["child"],
        status: "completed",
        agentsStates: {},
      },
    ],
  }
  const { open } = fixture({}, false, {
    requestAgent: () =>
      Effect.sync(() => {
        sends++
        return turn
      }),
    listTurns: () =>
      Effect.sync(() => ({
        data: [
          ++reads === 1 ? { ...turn, startedAt: 1, status: "interrupted" as const } : persisted,
        ],
        nextCursor: null,
        backwardsCursor: null,
      })),
  })
  expect((await Effect.runPromise(open().spawnAgent("persist"))).id).toBe("child")
  expect(sends).toBe(1)
  expect(reads).toBe(2)
})

const checkout = {
  _tag: "Preflight",
  plugin: "demo",
  projectId: "repo",
  chatId: "parent",
  agentId: "worker",
  key: "job",
} as const

test("local guard is opt-in and never an all-client proof, stale checks never send work", async () => {
  let active = true
  const guarded = { status: "guarded", chatId: "parent", reason: "local" } as const
  const { service } = makeTestSessions({
    protection: (chatId) =>
      Effect.succeed(active ? guarded : { status: "blocked", chatId, reason: "missing" }),
    createGuarded: () => Effect.succeed(guarded),
    createProtected: () => Effect.succeed(guarded),
    startWorktreeTurn: () => Effect.die("unguarded dispatch"),
    requestAgent: () => Effect.die("unguarded spawn"),
  })
  const start = service.startWorktreeTurn
  if (!start || !service.createGuarded) throw new Error("Missing test capability")
  expect((await Effect.runPromise(Effect.flip(service.createProtected("origin")))).reason).toBe(
    "incompatible",
  )
  expect((await Effect.runPromise(Effect.flip(service.createGuarded("parent")))).reason).toBe(
    "incompatible",
  )
  await Effect.runPromise(Effect.flip(start(checkout, "work")))
  const later = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        yield* Effect.flip(start(checkout, "work"))
        expect((yield* service.protection("parent")).status).toBe("guarded")
        const deferred = start(checkout, "work")
        active = false
        yield* Effect.flip(service.requestAgent("parent"))
        yield* Effect.flip(deferred)
        return { deferred }
      }),
    ),
  )
  active = true
  await Effect.runPromise(Effect.flip(later.deferred))
})

test("a deferred dispatch keeps the parent and child of the checked checkout", () => {
  const { service } = makeTestSessions({
    protection: (chatId) => Effect.succeed({ chatId, status: "guarded", reason: "test" }),
    startWorktreeTurn: (target) => {
      expect(target).toEqual(checkout)
      return Effect.succeed(turn)
    },
  })
  const start = service.startWorktreeTurn
  if (!start) throw new Error("Missing guard")
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        yield* service.protection("parent")
        const target = { ...checkout }
        const action = start(target, "work")
        Object.assign(target, { chatId: "other", agentId: "another" })
        expect(yield* action).toEqual(turn)
      }),
    ),
  )
})

test("worktree dispatch never falls back to an ordinary turn without a lease", async () => {
  const { open, calls } = fixture()
  const action = open().dispatch("job", "child", "work", { worktree: true })
  expect(await Effect.runPromise(Effect.flip(action))).toMatchObject({ reason: "Unavailable" })
  expect(calls).toEqual([])
})

test("read-only dispatch requires a worktree and cannot reuse a writable receipt", () => {
  const { open, calls } = fixture()
  const jobs = open()
  const read = { worktree: true, readOnly: true }
  const invalid = jobs.dispatch("job", "child", "work", { readOnly: true })
  expect(Effect.runSync(Effect.flip(invalid))).toMatchObject({ reason: "InvalidInput" })
  const task = jobs.dispatch("job", "child", "work", read)
  expect(Effect.runSync(Effect.flip(task))).toMatchObject({ reason: "Unavailable" })
  expect(Effect.runSync(jobs.read("job"))).toBeUndefined()
  Effect.runSync(jobs.dispatch("job", "child", "work"))
  expect(Effect.runSync(Effect.flip(task))).toMatchObject({ reason: "WrongScope" })
  expect(calls).toEqual(["send child"])
})

test("parallel read-only turns recheck the same reservation independently and stop on revocation", async () => {
  const calls: string[] = []
  let active = true
  let checks = 0
  const { service } = makeTestSessions({
    protection: (chatId) =>
      Effect.map(Effect.yieldNow, () => {
        checks++
        return {
          chatId,
          status: active ? ("protected" as const) : ("blocked" as const),
          reason: "test",
        }
      }),
    startReadOnlyWorktreeTurn: ({ agentId }) => {
      calls.push(agentId)
      return Effect.succeed(turn)
    },
    startWorktreeTurn: () => Effect.die("unexpected writable turn"),
  })
  const start = service.startReadOnlyWorktreeTurn
  if (!start) throw new Error("Missing read-only capability")
  const late = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        yield* Effect.flip(start(checkout, "unverified"))
        yield* service.protection("parent")
        yield* Effect.forEach(["a", "b"], (agentId) => start({ ...checkout, agentId }, "read"), {
          concurrency: 2,
        })
        const deferred = start(checkout, "stale")
        active = false
        yield* Effect.flip(deferred)
        return { deferred }
      }),
    ),
  )
  active = true
  await Effect.runPromise(Effect.flip(late.deferred))
  expect(checks).toBe(4)
  expect(calls.toSorted()).toEqual(["a", "b"])
})
