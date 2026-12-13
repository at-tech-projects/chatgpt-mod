import { afterAll, beforeAll, expect, test } from "bun:test"

import {
  ConversationState,
  definePlugin,
  PluginContext,
  requestWorktreeAccess,
  SessionError,
  Sessions,
  WorktreeAccessRequest,
  type WorktreeReply,
  type WorktreeRequest,
  Worktrees,
  worktreesAvailable,
} from "@chatgpt-mod/sdk"
import { createCodexSimulator, testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

import { thread } from "../fixtures/agent-fixture.ts"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("availability uses the scoped plugin and fixed placeholders and only accepts Available", async () => {
  const seen: WorktreeRequest[] = []
  const answers: WorktreeReply[] = [
    { _tag: "Available" },
    { _tag: "Error", code: "PermissionDenied" },
    { _tag: "Ready", cwd: "C:/fixture", branch: "example", head: "abc" },
    { _tag: "Released" },
  ]
  const core = testCore({
    worktrees: {
      execute: (request) =>
        Effect.sync(() => {
          seen.push(request)
          return answers.shift() ?? ({ _tag: "Error", code: "Unavailable" } as const)
        }),
    },
  })
  const results: boolean[] = []
  const probe = worktreesAvailable("project", "chat")
  const consumer = (id: string) =>
    definePlugin({
      id,
      config: Schema.Struct({}),
      inject: [Worktrees],
      setup: () =>
        Effect.gen(function* () {
          results.push(yield* probe)
        }),
    })
  const owners = ["one", "two", "three", "four"]
  const host = await core.start(...owners.map(consumer))
  await host.close()
  expect(results).toEqual([true, false, false, false])
  expect(seen).toEqual(
    owners.map((plugin) => ({
      _tag: "Available" as const,
      plugin,
      projectId: "project",
      chatId: "chat",
      agentId: "available",
      key: "available",
    })),
  )
})

test("testCore denies worktree access by default and publishes the injected service", async () => {
  const request: WorktreeRequest = {
    _tag: "Acquire",
    plugin: "demo",
    projectId: "project",
    chatId: "chat",
    agentId: "agent",
    key: "run",
  }
  const ready: WorktreeReply = { _tag: "Ready", branch: "example", cwd: "C:/fixture", head: "abc" }
  const replies: WorktreeReply[] = []
  const plugin = definePlugin({
    id: "demo",
    config: Schema.Struct({}),
    inject: [Worktrees],
    setup: () =>
      Effect.gen(function* () {
        const { execute } = yield* Worktrees
        replies.push(yield* execute(request))
      }),
  })
  const denied = await testCore().start(plugin)
  await denied.close()
  const seen: WorktreeRequest[] = []
  const worktrees: Worktrees["Service"] = {
    execute: (value) =>
      Effect.sync(() => {
        seen.push(value)
        return ready
      }),
  }
  const core = testCore({ worktrees })
  const allowed = await core.start(plugin)
  await allowed.close()
  expect(core.worktrees).toBe(worktrees)
  expect(seen).toEqual([request])
  expect(replies).toEqual([{ _tag: "Error", code: "PermissionDenied" }, ready])
})

const asPlugin = <A>(
  core: ReturnType<typeof testCore>,
  effect: Effect.Effect<A, never, Worktrees | Sessions | PluginContext | ConversationState>,
) =>
  effect.pipe(
    Effect.provideService(Worktrees, core.worktrees),
    Effect.provideService(Sessions, core.sessions.service),
    Effect.provideService(ConversationState, { current: core.conversation }),
    Effect.provideService(PluginContext, { id: "demo", name: "Demo", publish: () => Effect.void }),
  )

const ask = requestWorktreeAccess("project", "parent")
const target = { plugin: "demo", projectId: "project", chatId: "parent", cwd: "/project" }

test("access validates the same identifiers as worktree operations and a bounded directory", () => {
  const valid = Schema.is(WorktreeAccessRequest)
  expect(valid({ ...target, cwd: "x".repeat(32_767) })).toBe(true)
  for (const cwd of ["", " /repo", "/repo ", "a\u0085b", "x".repeat(32_768)]) {
    expect(valid({ ...target, cwd })).toBe(false)
  }
  expect(valid({ ...target, plugin: "a".repeat(121) })).toBe(false)
  expect(valid({ ...target, chatId: "p".repeat(513) })).toBe(false)
  expect(valid({ ...target, projectId: "p\nq" })).toBe(false)
})

test("the simulator grants only the requested project and probing never asks or renews", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const host = await sim.spawn()
  const { core } = host
  try {
    const { createGuarded } = core.sessions.service
    if (!createGuarded) throw new Error("Missing guard")
    const { chatId } = await Effect.runPromise(createGuarded("chat"))
    core.showChat(chatId)
    const probe = asPlugin(core, worktreesAvailable("project", chatId))
    expect(await Effect.runPromise(probe)).toBe(false)
    expect(sim.trees.accessRequests).toEqual([])
    const confirmation = asPlugin(core, requestWorktreeAccess("project", chatId))
    expect(await Effect.runPromise(confirmation)).toBe("Available")
    expect(await Effect.runPromise(probe)).toBe(true)
    expect(await Effect.runPromise(asPlugin(core, worktreesAvailable("other", chatId)))).toBe(false)
    sim.trees.authorize(false)
    expect(await Effect.runPromise(probe)).toBe(false)
    expect(sim.trees.accessRequests).toEqual([
      { ...target, chatId, cwd: sim.server.thread(chatId).cwd },
    ])
    expect(sim.trees.active()).toEqual([])
  } finally {
    await host.close()
  }
})

test("a missing capability cannot grant access even when the probe succeeds", () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const reads: string[] = []
  const core = testCore({
    worktrees: sim.trees.service,
    sessions: {
      read: (id) => {
        reads.push(id)
        return Effect.succeed(thread(id))
      },
    },
  })
  try {
    core.showChat("parent")
    expect(Effect.runSync(asPlugin(core, worktreesAvailable("project", "parent")))).toBe(true)
    expect(Effect.runSync(asPlugin(core, ask))).toBe("Unavailable")
    expect(reads).toEqual(["parent", "parent"])
    expect(sim.trees.accessRequests).toEqual([])
  } finally {
    core.dispose()
  }
})

test("an inactive chat, a wrong root or an invalid directory never reaches the host", () => {
  const sim = createCodexSimulator({ requestWorktreeAccess: "Available" })
  const root = thread("parent")
  let visible = root
  const core = testCore({
    worktrees: sim.trees.service,
    sessions: { read: () => Effect.succeed(visible) },
  })
  try {
    core.showChat("other")
    const confirmation = asPlugin(core, ask)
    expect(Effect.runSync(confirmation)).toBe("Unavailable")
    core.showChat("parent")
    for (const change of [
      { id: "other" },
      { parentThreadId: "other" },
      { projectId: "other" },
      { cwd: " /repo" },
    ]) {
      visible = { ...root, ...change }
      expect(Effect.runSync(confirmation)).toBe("Unavailable")
    }
    expect(sim.trees.accessRequests).toEqual([])
  } finally {
    core.dispose()
  }
})

test("a chat switch during confirmation invalidates the reply", async () => {
  const reads: string[] = []
  const core = testCore({
    sessions: {
      read: (id) => {
        reads.push(id)
        return Effect.succeed(thread(id))
      },
    },
    worktrees: {
      execute: () => Effect.succeed({ _tag: "Available" }),
      requestAccess: () =>
        Effect.gen(function* () {
          yield* Effect.yieldNow
          core.showChat("other")
          return "Available" as const
        }),
    },
  })
  try {
    core.showChat("parent")
    expect(await Effect.runPromise(asPlugin(core, ask))).toBe("Unavailable")
    expect(reads).toEqual(["parent", "parent"])
    expect(core.conversation.get().chatId).toBe("other")
  } finally {
    core.dispose()
  }
})

test("every reply is bound to the same root, project and exact directory on reread", () => {
  const root = thread("parent")
  for (const reply of [
    "Available",
    "Cancelled",
    "NotRepository",
    "Conflict",
    "Unavailable",
  ] as const) {
    const sim = createCodexSimulator({ requestWorktreeAccess: reply })
    let reads = 0
    let after: typeof root | undefined = root
    const core = testCore({
      worktrees: sim.trees.service,
      sessions: {
        read: () => {
          reads++
          const value = reads % 2 === 1 ? root : after
          return value
            ? Effect.succeed(value)
            : Effect.fail(new SessionError({ reason: "unavailable", message: "offline" }))
        },
      },
    })
    try {
      core.showChat("parent")
      const confirmation = asPlugin(core, ask)
      expect(Effect.runSync(confirmation)).toBe(reply)
      expect(Effect.runSync(asPlugin(core, worktreesAvailable("project", "parent")))).toBe(
        reply === "Available",
      )
      const changes = [
        undefined,
        { ...root, id: "other" },
        { ...root, parentThreadId: "other" },
        { ...root, projectId: "other" },
        { ...root, cwd: "/moved" },
      ]
      for (after of changes) {
        expect(Effect.runSync(confirmation)).toBe("Unavailable")
      }
      expect(reads).toBe(2 * (1 + changes.length))
      expect(sim.trees.accessRequests).toEqual([target, ...changes.map(() => target)])
    } finally {
      core.dispose()
    }
  }
})
