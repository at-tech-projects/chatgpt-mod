import { expect, test } from "bun:test"

import {
  openAgentJobs,
  openAgentWorktrees,
  PluginContext,
  Sessions,
  Storage,
  Worktrees,
  type WorktreeRequest,
  type WorktreeReply,
} from "@chatgpt-mod/sdk"
import { createCodexSimulator, fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { scope, thread, turn } from "../fixtures/agent-fixture.ts"

const setup = (storage = fakeStorage()) => {
  const paths = new Map<string, string>()
  const errors: string[] = []
  const calls: WorktreeRequest[] = []
  const flags = { dirty: false, ignoreBinding: false }
  const git = { head: "1234567", branch: "", move: false }
  const { service, emit } = makeTestSessions({
    read: (id) =>
      Effect.succeed({
        ...thread(id),
        cwd: paths.get(id) ?? "/project",
        projectId: git.move && paths.has(id) ? null : "project",
      }),
    bindWorktree: (id, cwd) =>
      Effect.sync(() => {
        if (!flags.ignoreBinding) paths.set(id, cwd)
      }),
  })
  const execute = (req: WorktreeRequest) =>
    Effect.sync((): WorktreeReply => {
      calls.push(req)
      if (req._tag === "Release")
        return flags.dirty ? { _tag: "Error", code: "Dirty" } : { _tag: "Released" }
      if (req._tag === "Preflight" && flags.dirty) return { _tag: "Error", code: "Dirty" }
      if (req._tag === "Integrate")
        return { _tag: "Integrated", branch: "main", head: req.revision }
      if (!("agentId" in req)) return { _tag: "Error", code: "InvalidRequest" }
      return {
        _tag: "Ready",
        cwd: "/trees/" + req.agentId,
        branch: git.branch || req.key,
        head: git.head,
      }
    })
  const start = openAgentWorktrees(scope, (reason) => {
    errors.push(reason)
  }).pipe(
    Effect.provideService(Sessions, service),
    Effect.provideService(Worktrees, { execute }),
    Effect.provideService(Storage, storage),
    Effect.provideService(PluginContext, {
      id: "pilot",
      name: "Pilot",
      publish: () => Effect.void,
    }),
  )
  const released = () => calls.filter((item) => item._tag === "Release").map((item) => item.agentId)
  return { start, flags, paths, emit, released, calls, errors, git }
}

const flush = Effect.yieldNow.pipe(Effect.andThen(Effect.yieldNow))

test("the last completed child turn owns the preview, and a fresh client reads its retired receipt", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const storage = fakeStorage()
  let cwd = "/project"
  let reads = 0
  let cold = false
  let completed = true
  const { service, emit } = makeTestSessions({
    read: (id) => {
      reads++
      if (id !== "one") return Effect.succeed(thread(id))
      return Effect.succeed({
        ...thread(id),
        cwd,
        ...(cold
          ? {
              status: { type: "notLoaded" as const },
              canAcceptDirectInput: null,
              projectId: null,
            }
          : {}),
      })
    },
    listTurns: () =>
      Effect.succeed({
        data: [completed ? { ...turn, status: "completed" as const } : turn],
        nextCursor: null,
        backwardsCursor: null,
      }),
    bindWorktree: (_, path) =>
      Effect.sync(() => {
        cwd = path
      }),
  })
  const open = openAgentWorktrees(scope).pipe(
    Effect.provideService(Sessions, service),
    Effect.provideService(Worktrees, sim.trees.service),
    Effect.provideService(Storage, storage),
    Effect.provideService(PluginContext, {
      id: "pilot",
      name: "Pilot",
      publish: () => Effect.void,
    }),
  )
  const args = ["one", "key", turn.id] as const
  const { head } = await Effect.runPromise(
    Effect.scoped(open.pipe(Effect.flatMap((trees) => trees.acquire("one", "key")))),
  )
  sim.trees.dirty("one")
  cold = true
  const saved = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const trees = yield* open
        expect(yield* trees.commitReceipt(...args)).toBeUndefined()
        completed = false
        yield* Effect.flip(trees.previewCommit(...args))
        completed = true
        yield* Effect.flip(trees.previewCommit("one", "key", "prior"))
        yield* Effect.flip(trees.previewCommit("one", "other", turn.id))
        const stale = yield* trees.previewCommit(...args)
        sim.trees.dirty("one")
        yield* Effect.flip(trees.commit(...args, stale.fingerprint))
        const preview = yield* trees.previewCommit(...args)
        expect(preview.base).toBe(head)
        const result = yield* trees.commit(...args, preview.fingerprint)
        expect(result).toEqual({ ...preview, revision: sim.trees.head("one") })
        expect((yield* trees.preflight("one", "key")).base).toBe(head)
        yield* Effect.flip(trees.commit(...args, preview.fingerprint))
        emit({ kind: "deleted", threadId: "one" })
        yield* flush
        expect(sim.trees.released).toEqual(["one"])
        return result
      }),
    ),
  )
  const before = reads
  const lookup = Effect.scoped(open.pipe(Effect.flatMap((trees) => trees.commitReceipt(...args))))
  expect(await Effect.runPromise(lookup)).toEqual(saved)
  expect(reads).toBe(before)
  sim.trees.authorize(false)
  expect(await Effect.runPromise(Effect.flip(lookup))).toContain("PermissionDenied")
})

test("a session change during turn lookup blocks the write before calling the host", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  let cwd = "/project"
  let sessionId = "initial"
  let change = false
  const { service } = makeTestSessions({
    read: (id) => Effect.succeed(id === "one" ? { ...thread(id), cwd, sessionId } : thread(id)),
    bindWorktree: (_, path) =>
      Effect.sync(() => {
        cwd = path
      }),
    listTurns: () =>
      Effect.sync(() => {
        if (change) sessionId = "other"
        return {
          data: [{ ...turn, status: "completed" as const }],
          nextCursor: null,
          backwardsCursor: null,
        }
      }),
  })
  const open = openAgentWorktrees(scope).pipe(
    Effect.provideService(Sessions, service),
    Effect.provideService(Worktrees, sim.trees.service),
    Effect.provideService(Storage, fakeStorage()),
    Effect.provideService(PluginContext, {
      id: "pilot",
      name: "Pilot",
      publish: () => Effect.void,
    }),
  )
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const trees = yield* open
        const args = ["one", "key", turn.id] as const
        const initial = yield* trees.acquire("one", "key")
        sim.trees.dirty("one")
        const preview = yield* trees.previewCommit(...args)
        change = true
        expect(yield* Effect.flip(trees.commit(...args, preview.fingerprint))).toContain("Conflict")
        expect(sim.trees.head("one")).toBe(initial.head)
        expect(yield* trees.commitReceipt(...args)).toBeUndefined()
      }),
    ),
  )
})

test("a reloaded client can resume the same native child in its recorded worktree", async () => {
  const storage = fakeStorage()
  const f = setup(storage)
  await Effect.runPromise(
    Effect.scoped(f.start.pipe(Effect.flatMap((trees) => trees.acquire("one", "142")))),
  )
  const agent = { ...thread("one"), projectId: null, cwd: "/trees/one" }
  let loaded = false
  const { service } = makeTestSessions({
    read: (id) =>
      Effect.succeed(
        id === scope.chatId
          ? thread(id)
          : loaded
            ? agent
            : { ...agent, status: { type: "notLoaded" as const }, canAcceptDirectInput: null },
      ),
    resume: () => {
      loaded = true
      return Effect.succeed({
        thread: agent,
        turnsBackwardsCursor: null,
        itemsBackwardsCursor: null,
        collaborationMode: null,
      })
    },
  })
  const jobs = Effect.runSync(
    openAgentJobs(scope).pipe(
      Effect.provideService(Sessions, service),
      Effect.provideService(Storage, storage),
      Effect.provideService(PluginContext, {
        id: "pilot",
        name: "Pilot",
        publish: () => Effect.void,
      }),
    ),
  )
  expect(Effect.runSync(jobs.resumeAgent("one"))).toEqual(agent)
})

test("a native child keeps its exact lease if a change of folder drops the inferred project", async () => {
  const f = setup()
  f.git.move = true
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const trees = yield* f.start
        yield* trees.acquire("one", "142")
        expect(yield* trees.owner("142")).toBe("one")
        yield* Effect.flip(trees.acquire("two", "142"))
        f.git.head = "7654321"
        expect(yield* trees.preflight("one", "142")).toMatchObject({
          base: "1234567",
          head: "7654321",
        })
        f.flags.dirty = true
        expect(yield* Effect.flip(trees.preflight("one", "142"))).toContain("Dirty")
        f.flags.dirty = false
        f.git.branch = "other"
        yield* Effect.flip(trees.check("one", "142"))
        f.git.branch = ""
        f.paths.set("one", "/trees/two")
        yield* Effect.flip(trees.check("one", "142"))
        expect(f.released()).toEqual([])
      }),
    ),
  )
})

test("only destruction releases the exact child worktree and duplicate deletion is idempotent", async () => {
  const f = setup()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const leases = yield* f.start
        yield* leases.acquire("one", "142")
        yield* leases.acquire("two", "143")
        expect((yield* leases.check("one", "142")).cwd).toBe("/trees/one")
        for (const kind of ["closed", "archived", "reverted"] as const)
          f.emit({ kind, threadId: "one" })
        f.emit({ kind: "deleted", threadId: "other" })
        yield* flush
        expect(f.released()).toEqual([])
        f.emit({ kind: "deleted", threadId: "one" })
        f.emit({ kind: "deleted", threadId: "one" })
        yield* flush
        expect(f.released()).toEqual(["one"])
        yield* Effect.flip(leases.check("one", "142"))
        yield* leases.check("two", "143")
        expect(f.errors).toEqual([])
      }),
    ),
  )
  expect(f.released()).toEqual(["one"])
})

test("retained worktrees remain visible, then resume cleanup on next load", async () => {
  const storage = fakeStorage()
  const f = setup(storage)
  f.flags.dirty = true
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const leases = yield* f.start
        yield* leases.acquire("one", "142")
        f.emit({ kind: "deleted", threadId: "one" })
        yield* flush
        expect(f.errors).toEqual(["Worktree · Dirty"])
        expect(yield* leases.retained).toMatchObject([
          { agentId: "one", key: "142", deleting: true, reason: "Dirty" },
        ])
        yield* Effect.flip(leases.check("one", "142"))
      }),
    ),
  )
  const next = setup(storage)
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const leases = yield* next.start
        yield* flush
        expect(next.released()).toEqual(["one"])
        expect(yield* leases.retained).toEqual([])
      }),
    ),
  )
})

test("reject the parent, mismatched key and stale or ignored bindings", async () => {
  const f = setup()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const leases = yield* f.start
        yield* Effect.flip(leases.acquire(scope.chatId, "142"))
        expect(f.calls).toEqual([])
        f.flags.ignoreBinding = true
        expect(yield* Effect.flip(leases.acquire("one", "142"))).toContain("WrongScope")
        f.flags.ignoreBinding = false
        yield* leases.acquire("one", "142")
        yield* Effect.flip(leases.acquire("one", "143"))
        f.paths.set("one", "/project")
        yield* Effect.flip(leases.check("one", "142"))
        yield* Effect.flip(leases.acquire("one", "142"))
        expect(f.paths.get("one")).toBe("/project")
      }),
    ),
  )
})

test("bases reach only a first acquisition and integration keeps the scope without an agent", async () => {
  const f = setup()
  const bases = ["a".repeat(40), "b".repeat(40)]
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const trees = yield* f.start
        yield* trees.acquire("one", "142", bases)
        yield* trees.check("one", "142")
        yield* trees.acquire("two", "143", [])
        expect(yield* trees.integrate("142", "c".repeat(40))).toEqual({
          branch: "main",
          head: "c".repeat(40),
        })
      }),
    ),
  )
  const target = { ...scope, plugin: "pilot" }
  expect(f.calls).toEqual([
    { ...target, _tag: "Acquire", agentId: "one", key: "142", bases },
    { ...target, _tag: "Check", agentId: "one", key: "142" },
    { ...target, _tag: "Acquire", agentId: "two", key: "143" },
    { ...target, _tag: "Integrate", key: "142", revision: "c".repeat(40) },
  ])
})
