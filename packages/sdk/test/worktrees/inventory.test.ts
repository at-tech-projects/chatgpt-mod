import { expect, test } from "bun:test"

import {
  PluginContext,
  projectWorktrees,
  Sessions,
  Storage,
  Worktrees,
  openStorage,
  type WorktreeRequest,
  type WorktreeReply,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { leases } from "../../src/worktrees/agent-workspace.ts"
import { thread } from "../fixtures/agent-fixture.ts"

test("project inventory never releases on read, and retries only a matching retained clean checkout", () => {
  const binding = { cwd: "/trees/worker", branch: "work", base: "1234567" }
  let active = false
  let dirty = false
  const calls: WorktreeRequest[] = []
  const execute = (req: WorktreeRequest) =>
    Effect.sync((): WorktreeReply => {
      calls.push(req)
      if (req._tag === "Release") return { _tag: "Released" }
      if (dirty) return { _tag: "Error", code: "Dirty" }
      return { _tag: "Ready", cwd: binding.cwd, branch: binding.branch, head: binding.base }
    })
  const { service } = makeTestSessions({
    read: (id) =>
      Effect.succeed({
        ...thread(id),
        cwd: binding.cwd,
        status: active ? { type: "active", activeFlags: [] } : { type: "notLoaded" },
      }),
  })
  Effect.runSync(
    Effect.gen(function* () {
      const db = yield* openStorage({ projectId: "project", chatId: "parent" })
      const lease = { agentId: "worker", key: "job", deleting: false, reason: "", binding }
      yield* db.transaction(leases, () => [lease])
      const inventory = projectWorktrees("project", ["parent", "parent"])
      expect(yield* projectWorktrees("other", ["parent"]).list).toEqual([])
      const [kept] = yield* inventory.list
      if (!kept) throw new Error("Missing checkout")
      expect(kept.state).toBe("retained")
      yield* Effect.flip(inventory.retry({ ...kept, state: "ready" }))
      yield* db.transaction(leases, () => [{ ...lease, deleting: true, reason: "Dirty" }])
      const [ready] = yield* inventory.list
      if (!ready) throw new Error("Missing retained checkout")
      expect(ready.state).toBe("ready")
      active = true
      yield* Effect.flip(inventory.retry(ready))
      active = false
      dirty = true
      yield* Effect.flip(inventory.retry(ready))
      expect(calls.some((req) => req._tag === "Release")).toBe(false)
      dirty = false
      yield* inventory.retry(ready)
      expect(yield* inventory.list).toEqual([])
      yield* Effect.flip(inventory.retry(ready))
      expect(calls.filter((req) => req._tag === "Release")).toHaveLength(1)
    }).pipe(
      Effect.provideService(Worktrees, { execute }),
      Effect.provideService(Sessions, service),
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "inventory",
        name: "Inventory",
        publish: () => Effect.void,
      }),
    ),
  )
})
