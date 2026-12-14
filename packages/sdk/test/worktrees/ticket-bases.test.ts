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

import { scope } from "../fixtures/agent-fixture.ts"

const head = (reply: WorktreeReply) =>
  reply._tag === "Ready" ? reply.head : reply._tag === "Error" ? reply.code : reply._tag

test("an older host or a refused integration surfaces the host's code", () => {
  const replies: WorktreeReply[] = [
    { _tag: "Error", code: "InvalidRequest" },
    { _tag: "Error", code: "Dirty" },
    { _tag: "Ready", cwd: "/trees/x", branch: "x", head: "x" },
  ]
  const execute = () => Effect.sync(() => replies.shift() ?? { _tag: "Released" as const })
  const outcome = Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        const trees = yield* openAgentWorktrees(scope)
        return yield* Effect.forEach([1, 2, 3], () =>
          Effect.flip(trees.integrate("142", "d".repeat(40))),
        )
      }),
    ).pipe(
      Effect.provideService(Sessions, makeTestSessions({}).service),
      Effect.provideService(Worktrees, { execute }),
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "pilot",
        name: "Pilot",
        publish: () => Effect.void,
      }),
    ),
  )
  expect(outcome).toEqual([
    "Worktree · InvalidRequest",
    "Worktree · Dirty",
    "Worktree · Unconfirmed",
  ])
})

test("the simulated host merges reviewed bases once per ticket and integrates by fast-forward", () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const run = (request: WorktreeRequest) => Effect.runSync(sim.trees.service.execute(request))
  const target = { plugin: "pilot", projectId: "project", chatId: "chat" }
  const acquire = (key: string, bases?: string[]) =>
    run({ _tag: "Acquire", ...target, agentId: "agent-" + key, key, ...(bases && { bases }) })
  const root = head(acquire("1"))
  sim.trees.commit("agent-1", "1".repeat(40))
  expect(head(acquire("2", ["1".repeat(40)]))).toBe("1".repeat(40))
  expect(head(acquire("3", ["1".repeat(40)]))).toBe("1".repeat(40))
  sim.trees.commit("agent-2", "2".repeat(40))
  sim.trees.commit("agent-3", "3".repeat(40))
  const bases = ["1".repeat(40), "2".repeat(40), "3".repeat(40)]
  const merged = head(acquire("4", bases))
  expect(head(acquire("4/scope", bases.toReversed()))).toBe(merged)
  expect(sim.trees.parents(merged)).toEqual(["2".repeat(40), "3".repeat(40)])
  expect(head(acquire("5", ["f".repeat(40)]))).toBe("InvalidRequest")
  const integrate = (key: string, revision: string) =>
    run({ _tag: "Integrate", ...target, key, revision })
  sim.trees.editMain()
  expect(integrate("1", "1".repeat(40))).toEqual({ _tag: "Error", code: "Dirty" })
  sim.trees.editMain(false)
  expect(integrate("1", "2".repeat(40))).toEqual({ _tag: "Error", code: "Conflict" })
  expect(integrate("1", "1".repeat(40))).toEqual({
    _tag: "Integrated",
    branch: "main",
    head: "1".repeat(40),
  })
  expect(integrate("1", "1".repeat(40))).toEqual({
    _tag: "Integrated",
    branch: "main",
    head: "1".repeat(40),
  })
  expect(sim.trees.main()).toEqual({ branch: "main", head: "1".repeat(40), dirty: false })
  expect(root).toBe("0".repeat(40))
  expect(head(acquire("6", ["1".repeat(40)]))).toBe("1".repeat(40))
  sim.trees.legacyHost()
  expect(head(acquire("7", ["1".repeat(40)]))).toBe("InvalidRequest")
  expect(head(acquire("8"))).toBe("1".repeat(40))
  expect(integrate("2", "2".repeat(40))).toEqual({ _tag: "Error", code: "InvalidRequest" })
  expect(sim.trees.acquisitions.map((item) => item.bases.length)).toEqual([
    0, 1, 1, 3, 3, 1, 1, 1, 0,
  ])
})
