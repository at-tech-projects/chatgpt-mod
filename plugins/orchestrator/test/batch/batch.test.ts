import { expect, test } from "bun:test"

import { fakeStorage } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { checks, development, review, specification } from "../turns.ts"
import { fixture, ticket } from "./fixture.ts"

const one = ticket("1")
const two = ticket("2")

test("never provision the next native child while the ticket branch belongs to the previous one", async () => {
  const f = fixture()
  const batch = await Effect.runPromise(f.open())
  await Effect.runPromise(batch.start([one]))
  f.options.owner = "child-1"
  f.finish(specification("spec"))
  await Effect.runPromise(batch.reconcile)
  await Effect.runPromise(batch.read)
  await Effect.runPromise(batch.act(one, "reviewed"))
  await Effect.runPromise(batch.reconcile)
  expect(f.provisions).toHaveLength(1)
  expect((await Effect.runPromise(batch.read))[0]?.detail).toContain("worktree de l’agent child-1")
  f.options.owner = ""
  await Effect.runPromise(batch.reconcile)
  await Effect.runPromise(batch.reconcile)
  expect(f.provisions).toHaveLength(2)
  expect(f.calls.at(-1)?.agent).toBe("child-2")
})

test.each(["0000000", "bbbbbbb"])(
  "an agent report cannot certify an unchanged or unrelated checkout %s",
  async (head) => {
    const f = fixture()
    const batch = await Effect.runPromise(f.open())
    await Effect.runPromise(batch.start([one]))
    f.finish(specification("spec"))
    await Effect.runPromise(batch.reconcile)
    await Effect.runPromise(batch.read)
    await Effect.runPromise(batch.act(one, "reviewed"))
    f.options.head = head
    f.finish(development("aaaaaaa"))
    await Effect.runPromise(batch.reconcile)
    expect((await Effect.runPromise(batch.read))[0]?.state).toBe("blocked")
    expect(f.calls).toHaveLength(2)
  },
)

test("refuse an unverified worktree before dispatch without blocking other tickets", async () => {
  const f = fixture()
  f.options.unavailableTree = "child-1"
  const batch = await Effect.runPromise(f.open())
  await Effect.runPromise(batch.start([one, two]))
  expect(f.calls.map((item) => item.agent)).toEqual(["child-2"])
  expect((await Effect.runPromise(batch.read))[0]?.state).toBe("blocked")
})

test("opening and reading never reserve or require protection, all writes fail closed", async () => {
  const f = fixture()
  f.options.protected = false
  const batch = await Effect.runPromise(f.open())
  expect(await Effect.runPromise(batch.read)).toEqual([])
  expect(f.guard).toEqual({ protection: 0, reservations: 0 })
  expect(await Effect.runPromise(Effect.flip(batch.start([one])))).toContain("Protection")
  f.options.protected = true
  f.options.parent = "B"
  await Effect.runPromise(Effect.flip(batch.act(one, "start")))
  expect(f.provisions).toHaveLength(0)
  expect(f.calls).toHaveLength(0)
  f.options.parent = "A"
  await Effect.runPromise(batch.start([one]))
  const before = await Effect.runPromise(batch.read)
  f.options.protected = false
  const actions = ["resume", "correct", "approve", "reviewed", "steer", "stop", "pause"] as const
  await Effect.runPromise(
    Effect.forEach(actions, (action) => Effect.flip(batch.act(one, action, "note"))),
  )
  await Effect.runPromise(Effect.flip(batch.reconcile))
  const back = await Effect.runPromise(f.open())
  expect(await Effect.runPromise(back.read)).toEqual(before)
  expect(f.actions).toEqual([])
  expect(f.calls).toHaveLength(1)
  expect(f.guard.reservations).toBe(0)
})

test("revoked worktree access prevents new children even in a protected session", async () => {
  const f = fixture()
  const batch = await Effect.runPromise(f.open())
  f.options.authorized = false
  expect(await Effect.runPromise(Effect.flip(batch.start([one])))).toContain("worktrees")
  expect(f.provisions).toHaveLength(0)
  expect(await Effect.runPromise(batch.read)).toEqual([])
})

test("a ticket changed during native provisioning does not reach the new child", async () => {
  const f = fixture()
  const batch = await Effect.runPromise(
    f.open(1, undefined, () =>
      f.provisions.length > 0 ? Effect.fail("Ticket périmé") : Effect.void,
    ),
  )
  await Effect.runPromise(batch.start([one]))
  expect(f.provisions).toHaveLength(1)
  expect(f.calls).toHaveLength(0)
  expect(await Effect.runPromise(batch.read)).toMatchObject([
    { state: "blocked", detail: "Ticket périmé" },
  ])
  await Effect.runPromise(batch.reconcile)
  expect(f.provisions).toHaveLength(1)
  expect(f.calls).toHaveLength(0)
})

test("revoked protection between a proven spawn and dispatch prevents the child turn", async () => {
  const f = fixture()
  f.options.revokeOnSpawn = true
  const batch = await Effect.runPromise(f.open())
  await Effect.runPromise(Effect.flip(batch.start([one, two])))
  expect(f.provisions).toHaveLength(1)
  expect(f.calls).toHaveLength(0)
  f.options.protected = true
  f.options.revokeOnSpawn = false
  await Effect.runPromise(batch.reconcile)
  expect(f.provisions).toHaveLength(2)
  expect(f.calls.map((call) => call.agent)).toEqual(["child-1", "child-2"])
})

test("ten tickets share three slots under strict delegation, including a paused turn and a pending stop", async () => {
  const f = fixture()
  const tickets = Array.from({ length: 10 }, (_, i) => ticket(String(i + 1)))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* f.service.requireDelegation("A")
        const batch = yield* f.open()
        yield* batch.start([...tickets, one])
        const first = yield* batch.read
        expect(first).toHaveLength(10)
        expect(first.filter((p) => p.state === "active").map((p) => p.agentId)).toEqual([
          "child-1",
          "child-2",
          "child-3",
        ])
        const worker = first.find((item) => item.id === two.id)
        if (worker?.jobId === undefined || worker.agentId === undefined)
          throw new Error("Missing worker assignment")
        const target = {
          jobId: worker.jobId,
          projectId: f.options.project,
          source: "sqlite",
          ticketVersion: two.version,
          chatId: "A",
          ticketId: two.id,
          agentId: worker.agentId,
          phase: worker.phase,
          attempt: 1,
          title: two.title,
        }
        yield* Effect.flip(batch.act(two, "steer", "Sans affectation"))
        yield* Effect.flip(
          batch.act(two, "steer", "Ancienne affectation", undefined, undefined, {
            ...target,
            jobId: "superseded/spec/1",
          }),
        )
        expect(f.actions).toEqual([])
        yield* batch.act(two, "steer", "Cible", undefined, undefined, target)
        yield* batch.act(one, "pause")
        yield* batch.act(two, "stop")
        yield* batch.reconcile
        expect(f.actions).toEqual([
          ["steer", "child-2", "turn-2", "Cible"],
          ["stop", "child-2", "turn-2"],
        ])
        expect(f.calls).toHaveLength(3)
        const paused = yield* batch.read
        expect(paused[0]).toMatchObject({ state: "paused", agentId: "child-1" })
        expect(paused[1]?.agentId).toBe("child-2")
        f.finish(specification("First"), {}, 0)
        f.finish("", { status: "interrupted" }, 1)
        yield* batch.reconcile
        expect(f.calls).toHaveLength(5)
        expect((yield* batch.read)[1]?.state).toBe("cancelled")
        yield* batch.act(one, "resume")
        expect((yield* batch.read)[0]?.state).toBe("waiting")
        for (let i = 2; i < 10; i++) {
          f.finish(specification("Spec " + String(i)), {}, i)
          yield* batch.reconcile
          expect((yield* batch.read).filter((p) => p.agentId !== undefined)).toHaveLength(
            Math.min(3, 9 - i),
          )
        }
        const final = yield* batch.read
        expect(final.filter((p) => p.state === "waiting")).toHaveLength(9)
        expect(new Set(f.calls.map((call) => call.agent)).size).toBe(10)
        expect(f.calls.some((call) => call.agent === "A")).toBe(false)
        expect(f.calls[0]?.text).not.toContain(two.body)
        expect(f.calls[1]?.text).toContain(two.body)
      }),
    ),
  )
})

test("only the shown attempt can be approved across windows, independently of other tickets", async () => {
  const f = fixture()
  const a = await Effect.runPromise(f.open())
  const b = await Effect.runPromise(f.open())
  await Effect.runPromise(a.start([one, two]))
  f.finish(specification("proposal"), {}, 0)
  f.finish(specification("unrelated"), {}, 1)
  await Effect.runPromise(a.reconcile)
  const before = await Effect.runPromise(a.read)
  await Effect.runPromise(b.read)
  await Effect.runPromise(a.act(one, "correct", "keyboard"))
  expect(f.calls.at(-1)?.text).toContain("keyboard")
  expect(f.calls.at(-1)?.text).not.toContain("unrelated")
  f.finish(specification("better"))
  await Effect.runPromise(a.reconcile)
  await Effect.runPromise(Effect.flip(b.act(one, "reviewed")))
  await Effect.runPromise(b.read)
  await Effect.runPromise(Effect.flip(b.act(one, "reviewed", undefined, before[0]?.revision)))
  await Effect.runPromise(Effect.flip(b.act({ ...one, version: "new" }, "reviewed")))
  expect(await Effect.runPromise(Effect.flip(a.act(two, "approve")))).toContain("Relisez")
  expect(f.calls).toHaveLength(3)
  await Effect.runPromise(a.act(two, "reviewed"))
  expect(f.calls.at(-1)?.text).toContain("unrelated")
  expect(f.calls.at(-1)?.text).not.toContain("better")
  expect((await Effect.runPromise(b.read))[0]?.steps[0]?.attempt).toBe(2)
})

test("the source includes the repo, storage includes the project, long ticket ids do not overflow receipt keys", async () => {
  const f = fixture()
  const longId = { ...one, id: "x".repeat(512) }
  const a = await Effect.runPromise(f.open(3, { kind: "github", repo: "owner/one" }))
  const b = await Effect.runPromise(f.open(3, { kind: "github", repo: "owner/two" }))
  await Effect.runPromise(a.start([longId]))
  expect(await Effect.runPromise(b.read)).toEqual([])
  await Effect.runPromise(b.start([longId]))
  f.finish(specification("first"), {}, 0)
  await Effect.runPromise(a.reconcile)
  expect((await Effect.runPromise(b.read))[0]).toMatchObject({
    state: "active",
    agentId: "child-2",
  })
  f.options.project = "other"
  const other = await Effect.runPromise(f.open(3, { kind: "github", repo: "owner/one" }))
  expect(await Effect.runPromise(other.read)).toEqual([])
  await Effect.runPromise(Effect.flip(a.reconcile))
  expect(f.calls).toHaveLength(2)
})

test("a missing or reused native child cannot receive a second task and other tickets progress", async () => {
  const f = fixture()
  const batch = await Effect.runPromise(f.open())
  f.options.child = "A"
  await Effect.runPromise(batch.start([one]))
  expect(f.calls).toHaveLength(0)
  f.options.child = "worker"
  await Effect.runPromise(batch.start([two, ticket("3")]))
  expect(f.calls.map((c) => c.agent)).toEqual(["worker"])
  expect((await Effect.runPromise(batch.read)).map((p) => p.state)).toEqual([
    "blocked",
    "active",
    "blocked",
  ])
})

test.each(["spawn", "dispatch"])(
  "the scheduler never repeats an unconfirmed %s after restart",
  async (lost) => {
    const f = fixture()
    f.options.lost = lost
    const a = await Effect.runPromise(f.open(1))
    await Effect.runPromise(a.start([one]))
    f.options.lost = ""
    const b = await Effect.runPromise(f.open(1))
    await Effect.runPromise(b.reconcile)
    await Effect.runPromise(b.start([one]))
    await Effect.runPromise(b.reconcile)
    expect((await Effect.runPromise(b.read))[0]?.state).toBe("blocked")
    expect(f.provisions).toHaveLength(1)
    expect(f.calls).toHaveLength(lost === "spawn" ? 0 : 1)
  },
)

test("the journal leaves headroom for incoming evidence before adding a second assignment", async () => {
  const f = fixture(fakeStorage({ quotaBytes: 140 * 1024 }))
  const batch = await Effect.runPromise(f.open(2))
  await Effect.runPromise(batch.start([one, two]))
  expect(f.calls).toHaveLength(1)
  expect(f.provisions).toHaveLength(1)
  const [, waiting] = await Effect.runPromise(batch.read)
  expect(waiting?.detail).toContain("Espace du journal insuffisant")
  f.finish(specification("Première spécification"))
  await Effect.runPromise(batch.reconcile)
  const [, updated] = await Effect.runPromise(batch.read)
  expect(f.provisions).toHaveLength(1)
  await Effect.runPromise(batch.act(two, "resume", "", updated?.revision))
  expect(f.calls).toHaveLength(2)
  expect(f.provisions).toHaveLength(2)
})

test("storage refusal and invalid limits prevent all coordination", async () => {
  const f = fixture(fakeStorage({ quotaBytes: 1 }))
  await Effect.runPromise(Effect.forEach([0, 1.5, 13], (n) => Effect.flip(f.open(n))))
  const batch = await Effect.runPromise(f.open())
  await Effect.runPromise(Effect.flip(batch.start([{ ...one, state: "closed" }])))
  expect(await Effect.runPromise(Effect.flip(batch.start([one])))).toContain("QuotaExceeded")
  expect(f.provisions).toHaveLength(0)
})

test.each([true, false])(
  "a restart rechecks the exact spec and test command before a review verdict of %s",
  async (approved) => {
    const f = fixture()
    const a = await Effect.runPromise(f.open())
    await Effect.runPromise(a.start([one]))
    f.finish(specification("original"))
    await Effect.runPromise(a.reconcile)
    await Effect.runPromise(a.read)
    f.finish(specification("replaced"))
    await Effect.runPromise(Effect.flip(a.act(one, "reviewed")))
    expect(f.calls).toHaveLength(1)
    f.finish(specification("original"))
    await Effect.runPromise(a.act(one, "reviewed"))
    f.options.head = "abc1234"
    f.finish(development("abc1234"))
    await Effect.runPromise(a.reconcile)
    f.finish("", checks("abc1234", 0))
    await Effect.runPromise(a.reconcile)
    f.finish(
      JSON.stringify({
        revision: "abc1234",
        command: "bun test",
        exitCode: 0,
        evidence: "case 12",
      }),
      {},
      2,
    )
    f.finish(review("abc1234", approved))
    const b = await Effect.runPromise(f.open())
    await Effect.runPromise(b.reconcile)
    const result = (await Effect.runPromise(b.read))[0]
    expect(result?.state).toBe("blocked")
    expect(result?.detail).toContain("périmée")
    expect(f.calls).toHaveLength(4)
  },
)

test("verified failures invalidate the code and rerun checks, stale answers never certify a new revision", async () => {
  const f = fixture()
  const batch = await Effect.runPromise(f.open())
  const finish = async (text: string, patch = {}) => {
    f.finish(text, patch)
    await Effect.runPromise(batch.reconcile)
  }
  await Effect.runPromise(batch.start([one]))
  await finish(specification("spec"))
  await Effect.runPromise(batch.read)
  await Effect.runPromise(batch.act(one, "reviewed"))
  f.options.head = "aaaaaaa"
  await finish(development("aaaaaaa"))
  await finish("", checks("aaaaaaa", 1))
  expect(f.calls.at(-1)?.text).toContain("case 12")
  f.options.head = "bbbbbbb"
  await finish(development("bbbbbbb"))
  await finish("", checks("bbbbbbb", 0))
  await finish(review("bbbbbbb", false))
  expect(f.calls.at(-1)?.text).toContain("focus")
  f.options.head = "ccccccc"
  await finish(development("ccccccc"))
  await finish("", checks("bbbbbbb", 0))
  const blocked = (await Effect.runPromise(batch.read))[0]
  expect(blocked?.state).toBe("blocked")
  expect(blocked?.detail).toContain("autre révision")
  await Effect.runPromise(batch.act(one, "correct", "fresh"))
  f.options.head = "ddddddd"
  await finish(development("ddddddd"))
  await finish("", checks("ddddddd", 0))
  await finish(review("ddddddd", true))
  const done = (await Effect.runPromise(batch.read))[0]
  expect(done?.state).toBe("done")
  expect(done?.steps.map((s) => s.attempt)).toEqual([1, 4, 4, 2])
  expect(done?.history.join(" ")).toContain("aaaaaaa")
  expect(done?.steps[3]?.evidence).toContain("ddddddd")
  const back = await Effect.runPromise(f.open())
  await Effect.runPromise(back.reconcile)
  await Effect.runPromise(back.reconcile)
  expect((await Effect.runPromise(back.read))[0]).toEqual(done)
  expect(f.calls).toHaveLength(11)
})

test("three corrections are the limit, no fifth revision after a fourth negative review", async () => {
  const f = fixture()
  const batch = await Effect.runPromise(f.open())
  await Effect.runPromise(batch.start([one]))
  f.finish(specification("spec"))
  await Effect.runPromise(batch.reconcile)
  await Effect.runPromise(batch.read)
  await Effect.runPromise(batch.act(one, "reviewed"))
  await Effect.runPromise(
    Effect.gen(function* () {
      for (const revision of ["aaaaaaa", "bbbbbbb", "ccccccc", "ddddddd"]) {
        f.options.head = revision
        f.finish(development(revision))
        yield* batch.reconcile
        f.finish("", checks(revision, 0))
        yield* batch.reconcile
        f.finish(review(revision, false))
        yield* batch.reconcile
      }
    }),
  )
  const last = (await Effect.runPromise(batch.read))[0]
  expect(last?.state).toBe("blocked")
  expect(last?.detail).toContain("Limite")
  await Effect.runPromise(Effect.flip(batch.act(one, "correct", "again")))
  await Effect.runPromise(batch.reconcile)
  expect(f.calls).toHaveLength(13)
})
