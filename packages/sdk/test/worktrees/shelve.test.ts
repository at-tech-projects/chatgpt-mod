import { expect, test } from "bun:test"

import {
  openAgentWorktrees,
  PluginContext,
  Sessions,
  Storage,
  Worktrees,
  type WorktreeReply,
  type WorktreeRequest,
} from "@chatgpt-mod/sdk"
import { createCodexSimulator, fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { scope, thread } from "../fixtures/agent-fixture.ts"

type Execute = (request: WorktreeRequest) => Effect.Effect<WorktreeReply>

// One child bound to its copy. `busy` simulates a turn still running, `failed` a turn that
// the provider ended with an error.
const client = (execute: Execute) => {
  const state = { busy: false, failed: false }
  const paths = new Map<string, string>()
  const { service } = makeTestSessions({
    read: (id) =>
      Effect.succeed({
        ...thread(id),
        cwd: paths.get(id) ?? "/project",
        ...(state.busy && id !== scope.chatId && { status: { type: "active", activeFlags: [] } }),
        ...(state.failed && id !== scope.chatId && { status: { type: "systemError" } }),
      }),
    bindWorktree: (id, cwd) =>
      Effect.sync(() => {
        paths.set(id, cwd)
      }),
  })
  return {
    state,
    run: <A>(
      use: (
        trees: Effect.Success<ReturnType<typeof openAgentWorktrees>>,
      ) => Effect.Effect<A, string>,
    ) =>
      Effect.runPromise(
        Effect.scoped(openAgentWorktrees(scope).pipe(Effect.flatMap(use))).pipe(
          Effect.provideService(Sessions, service),
          Effect.provideService(Worktrees, { execute }),
          Effect.provideService(Storage, fakeStorage()),
          Effect.provideService(PluginContext, {
            id: "pilot",
            name: "Pilot",
            publish: () => Effect.void,
          }),
        ),
      ),
  }
}

test("shelve saves the changes of a child at rest once and leaves a clean copy with the same lease", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { run } = client(sim.trees.service.execute)
  const result = await run((trees) =>
    Effect.gen(function* () {
      const tree = yield* trees.acquire("one", "142")
      sim.trees.dirty("one")
      expect(yield* trees.preflight("one", "142").pipe(Effect.flip, Effect.orDie)).toBe(
        "Worktree · Dirty",
      )
      const saved = yield* trees.shelve("one", "142")
      // A repeated request, after a lost reply, returns the same save.
      expect(yield* trees.shelve("one", "142")).toEqual(saved)
      const after = yield* trees.preflight("one", "142")
      return { tree, saved, after }
    }),
  )
  expect(result.saved).toMatchObject({ base: result.tree.head, total: 1, paths: ["file.txt"] })
  expect(result.after.head).toBe(result.tree.head)
  expect(sim.trees.parents(result.saved?.revision ?? "")).toEqual([result.tree.head])
  expect(sim.trees.active().map(({ id }) => id)).toEqual(["one"])
})

test("a running child or another key never reaches the host", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const f = client(sim.trees.service.execute)
  const errors = await f.run((trees) =>
    Effect.gen(function* () {
      yield* trees.acquire("one", "142")
      sim.trees.dirty("one")
      const other = yield* trees.shelve("one", "143").pipe(Effect.flip, Effect.orDie)
      f.state.busy = true
      const busy = yield* trees.shelve("one", "142").pipe(Effect.flip, Effect.orDie)
      return [other, busy]
    }),
  )
  expect(errors).toEqual(["Worktree · Conflict", "Worktree · Conflict"])
  expect(sim.trees.shelves).toEqual([])
})

test("host refusals keep their code and an unexpected reply is unconfirmed", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  let replies: WorktreeReply[] = []
  const execute: Execute = (request) =>
    request._tag === "Shelve" && replies.length > 0
      ? Effect.sync(() => replies.shift() ?? { _tag: "Released" })
      : sim.trees.service.execute(request)
  const { run } = client(execute)
  const errors = await run((trees) =>
    Effect.gen(function* () {
      yield* trees.acquire("one", "142")
      sim.trees.dirty("one")
      sim.trees.ignoredFiles("one")
      const ignored = yield* trees.shelve("one", "142").pipe(Effect.flip, Effect.orDie)
      sim.trees.ignoredFiles("one", false)
      sim.trees.legacyHost()
      const legacy = yield* trees.shelve("one", "142").pipe(Effect.flip, Effect.orDie)
      sim.trees.legacyHost(false)
      replies = [{ _tag: "Released" }]
      const unexpected = yield* trees.shelve("one", "142").pipe(Effect.flip, Effect.orDie)
      return [ignored, legacy, unexpected]
    }),
  )
  expect(errors).toEqual([
    "Worktree · Dirty",
    "Worktree · InvalidRequest",
    "Worktree · Unconfirmed",
  ])
  expect(sim.trees.active().map(({ dirty }) => dirty)).toEqual([true])
})

test("a child whose last turn failed at the provider can still save its files", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { run, state } = client(sim.trees.service.execute)
  const saved = await run((trees) =>
    Effect.gen(function* () {
      yield* trees.acquire("one", "142")
      sim.trees.write("one", "src/reminders.js", "export const remind = 1\n")
      sim.trees.write("one", "test/reminders.test.js", "// test\n")
      state.failed = true
      return yield* trees.shelve("one", "142")
    }),
  )
  expect(saved?.paths.toSorted()).toEqual(["src/reminders.js", "test/reminders.test.js"])
  expect(sim.trees.files("one")).toEqual({})
})
