import { expect, test } from "bun:test"

import {
  agentResult,
  openAgentEvidence,
  openAgentJobs,
  openAgentWorktrees,
  PluginContext,
  SessionError,
  Sessions,
  type SessionTurn,
  Storage,
  Worktrees,
} from "@chatgpt-mod/sdk"
import { createCodexSimulator, fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { scope, thread, turn } from "../fixtures/agent-fixture.ts"

const message = { kind: "agent-message", id: "partial", text: "OK" } as const
const command = {
  kind: "command",
  id: "check",
  command: "bun test",
  status: "completed",
  exitCode: 0,
  output: "private",
} as const
const interrupted: SessionTurn = {
  ...turn,
  status: "interrupted",
  startedAt: 1,
  completedAt: 2,
  items: [message, command, { kind: "user-message", id: "prompt", text: "private" }],
}

const fixture = () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const archived: string[] = []
  const state = {
    child: thread("worker"),
    latest: interrupted,
    offline: false,
    storageFailure: false,
    onHistory: () => {},
    onArchive: (): Effect.Effect<void, SessionError> => Effect.void,
  }
  const storage = fakeStorage({ failure: () => (state.storageFailure ? "Unavailable" : undefined) })
  const { service } = makeTestSessions({
    read: (id) => Effect.succeed(id === "worker" ? state.child : thread(id)),
    bindWorktree: (_, cwd) =>
      Effect.sync(() => {
        state.child = { ...state.child, cwd }
      }),
    startTurn: () => Effect.succeed(turn),
    interruptTurn: () => Effect.void,
    listTurns: (id, options) => {
      expect(id).toBe("worker")
      expect(options?.itemsView).toBe("full")
      expect(options?.sortDirection).toBe("desc")
      if (state.offline)
        return Effect.fail(new SessionError({ reason: "unavailable", message: id }))
      state.onHistory()
      return Effect.succeed({ data: [state.latest], nextCursor: null, backwardsCursor: null })
    },
    archive: (id) => {
      archived.push(id)
      return state.onArchive()
    },
  })
  const open = (plugin = "pilot") =>
    Effect.gen(function* () {
      const jobs = yield* openAgentJobs(scope)
      const trees = yield* openAgentWorktrees(scope)
      const evidence = yield* openAgentEvidence(scope)
      return { jobs, trees, evidence }
    }).pipe(
      Effect.provideService(Sessions, service),
      Effect.provideService(Worktrees, sim.trees.service),
      Effect.provideService(Storage, storage),
      Effect.provideService(PluginContext, {
        id: plugin,
        name: "Pilot",
        publish: () => Effect.void,
      }),
    )
  const start = Effect.gen(function* () {
    const client = yield* open()
    yield* client.trees.acquire("worker", "key")
    const running = yield* client.jobs.dispatch("job", "worker", "task")
    return { ...client, running }
  })
  return { sim, state, archived, open, start, service }
}

test.each(["interrupted", "failed"] as const)(
  "finish archives a confirmed %s turn and never restores it as a success",
  async (status) => {
    const f = fixture()
    f.state.latest = { ...interrupted, status }
    const job = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { trees, jobs, evidence } = yield* f.start
          if (status === "interrupted") yield* jobs.interrupt("job")
          const saved = yield* jobs.reconcile("job")
          expect(saved.status).toBe(status)
          yield* trees.finish(saved, "key", evidence)
          expect(f.archived).toEqual(["worker"])
          expect(f.sim.trees.released).toEqual(["worker"])
          expect(yield* trees.owner("key")).toBeUndefined()
          return saved
        }),
      ),
    )
    f.state.offline = true
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { evidence, jobs } = yield* f.open()
          expect(yield* jobs.read("job")).toEqual(job)
          expect(yield* evidence.retirement(job)).toEqual({
            status,
            turnId: turn.id,
            items: [message, { ...command, output: null }],
          })
          yield* Effect.flip(evidence.result(job))
          yield* Effect.flip(evidence.retire(job))
          yield* Effect.flip(agentResult(f.service, job))
          yield* Effect.flip(
            evidence.result({ ...job, status: "completed" }, { ...turn, status: "completed" }),
          )
          yield* Effect.flip(evidence.retirement({ ...job, turnId: "other" }))
        }),
      ),
    )
  },
)

test("completed handoff still checks and retires the original success evidence", async () => {
  const f = fixture()
  f.state.latest = { ...interrupted, status: "completed" }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { trees, jobs, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        const saved = yield* evidence.result(job)
        f.state.latest = { ...f.state.latest, items: [] }
        yield* Effect.flip(trees.finish(job, "key", evidence))
        expect(f.archived).toEqual([])
        f.state.latest = { ...interrupted, status: "completed" }
        yield* trees.finish(job, "key", evidence)
        f.state.offline = true
        expect(yield* (yield* f.open()).evidence.result(job)).toEqual(saved)
        expect(f.sim.trees.released).toEqual(["worker"])
      }),
    ),
  )
})

test("an interrupt request, stale job, wrong client or uncertain last turn never authorizes archive", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { trees, jobs, evidence, running } = yield* f.start
        yield* Effect.flip(trees.finish(running, "key", evidence))
        const stopping = yield* jobs.interrupt("job")
        yield* Effect.flip(trees.finish(stopping, "key", evidence))
        yield* Effect.flip(trees.finish({ ...stopping, status: "interrupted" }, "key", evidence))
        const job = yield* jobs.observe("job", "worker", interrupted)
        const finish = trees.finish(job, "key", evidence)
        yield* Effect.flip(trees.finish(job, "other", evidence))
        yield* Effect.flip(trees.finish(job, "key", (yield* f.open("other")).evidence))
        yield* Effect.flip(trees.finish({ ...job, parentId: "other" }, "key", evidence))
        yield* Effect.flip(trees.finish({ ...job, turnId: null }, "key", evidence))
        yield* Effect.flip(trees.finish({ ...job, id: "missing" }, "key", evidence))
        for (const patch of [
          { status: "completed" },
          { status: "inProgress" },
          { status: "failed" },
          { completedAt: null },
          { id: "newer" },
          { itemsView: "summary" },
        ] as const) {
          f.state.latest = { ...interrupted, ...patch }
          yield* Effect.flip(finish)
        }
        f.state.latest = interrupted
        const child = f.state.child
        for (const patch of [
          { status: { type: "active", activeFlags: [] } },
          { status: { type: "systemError" } },
          { parentThreadId: "foreign" },
          { cwd: "/different" },
        ] as const) {
          f.state.child = { ...child, ...patch }
          yield* Effect.flip(finish)
        }
        f.state.child = child
        f.sim.trees.dirty("worker")
        expect(yield* Effect.flip(finish)).toContain("Dirty")
        expect(f.archived).toEqual([])
        expect(f.sim.trees.released).toEqual([])
        expect(yield* trees.owner("key")).toBe("worker")
        f.sim.trees.dirty("worker", false)
        f.state.child = { ...child, status: { type: "notLoaded" }, projectId: null }
        f.state.latest = { ...turn, status: "interrupted" }
        yield* finish
        expect(yield* evidence.retirement(job)).toEqual({
          status: "interrupted",
          turnId: turn.id,
          items: [],
        })
      }),
    ),
  )
})

test("another unfinished assignment blocks only the same child, even if its history lags", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, trees, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        yield* jobs.dispatch("unrelated", "sibling", "other task")
        yield* jobs.dispatch("competing", "worker", "new task")
        yield* Effect.flip(trees.finish(job, "key", evidence))
        expect(f.archived).toEqual([])
        expect(f.sim.trees.released).toEqual([])
        yield* jobs.observe("competing", "worker", interrupted)
        yield* Effect.flip(trees.finish(job, "key", evidence))
        expect(f.archived).toEqual([])
      }),
    ),
  )
})

test("two windows cannot archive the same interrupted job twice", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, trees, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        yield* jobs.dispatch("unrelated", "sibling", "other task")
        const second = yield* f.open()
        f.state.onArchive = () =>
          Effect.gen(function* () {
            f.state.onArchive = () => Effect.void
            expect(yield* Effect.isFailure(second.trees.finish(job, "key", second.evidence))).toBe(
              true,
            )
            expect(yield* Effect.isFailure(second.evidence.retirement(job))).toBe(true)
            expect(f.sim.trees.released).toEqual([])
          })
        yield* trees.finish(job, "key", evidence)
        expect(f.archived).toEqual(["worker"])
        expect(f.sim.trees.released).toEqual(["worker"])
      }),
    ),
  )
})

test("a failed save or a later turn during capture keeps the checkout and child untouched", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, trees, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        const finish = trees.finish(job, "key", evidence)
        f.state.latest = {
          ...interrupted,
          items: [{ ...message, text: "x".repeat(Storage.quotaBytes) }],
        }
        yield* Effect.flip(finish)
        f.state.latest = interrupted
        let reads = 0
        f.state.onHistory = () => {
          if (++reads === 2) f.state.latest = { ...turn, id: "new" }
        }
        yield* Effect.flip(finish)
        expect(reads).toBe(2)
        yield* Effect.flip(evidence.retirement(job))
        expect(f.archived).toEqual([])
        expect(f.sim.trees.released).toEqual([])
      }),
    ),
  )
})

test("an unconfirmed archive cannot release a tree, retire a result or be resent after reload", async () => {
  const f = fixture()
  f.state.onArchive = () =>
    Effect.fail(new SessionError({ reason: "unavailable", message: "lost reply" }))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, trees, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        yield* Effect.flip(trees.finish(job, "key", evidence))
        const next = yield* f.open()
        yield* Effect.flip(next.trees.finish(job, "key", next.evidence))
        yield* Effect.flip(next.evidence.retirement(job))
        expect(f.archived).toEqual(["worker"])
        expect(f.sim.trees.released).toEqual([])
        expect(yield* next.trees.owner("key")).toBe("worker")
      }),
    ),
  )
})

test("a new dispatch during archive blocks release even when the old outcome is durable", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, trees, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        const other = yield* f.open()
        f.state.onArchive = () =>
          other.jobs.dispatch("new", "worker", "other task").pipe(Effect.orDie, Effect.asVoid)
        yield* Effect.flip(trees.finish(job, "key", evidence))
        expect(f.archived).toEqual(["worker"])
        expect(f.sim.trees.released).toEqual([])
        expect(yield* trees.owner("key")).toBe("worker")
        expect((yield* evidence.retirement(job)).status).toBe("interrupted")
      }),
    ),
  )
})

test("a failed retirement write after archive leaves no pending release", async () => {
  const f = fixture()
  f.state.onArchive = () =>
    Effect.sync(() => {
      f.state.storageFailure = true
    })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, trees, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        yield* Effect.flip(trees.finish(job, "key", evidence))
        f.state.storageFailure = false
        const next = yield* f.open()
        yield* Effect.flip(next.evidence.retirement(job))
        expect(yield* next.trees.retained).toEqual([])
        expect(yield* next.trees.owner("key")).toBe("worker")
        expect(f.sim.trees.released).toEqual([])
      }),
    ),
  )
})

test("the host checks cleanliness again after archive and retains a newly dirty tree", async () => {
  const f = fixture()
  f.state.onArchive = () =>
    Effect.sync(() => {
      f.sim.trees.dirty("worker")
    })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { jobs, trees, evidence } = yield* f.start
        const job = yield* jobs.reconcile("job")
        expect(yield* Effect.flip(trees.finish(job, "key", evidence))).toContain("Dirty")
        expect(f.archived).toEqual(["worker"])
        expect(f.sim.trees.released).toEqual([])
        expect(yield* trees.retained).toMatchObject([{ agentId: "worker", reason: "Dirty" }])
        expect((yield* evidence.retirement(job)).status).toBe("interrupted")
      }),
    ),
  )
})
