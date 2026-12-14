import { afterAll, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const {
  definePlugin,
  lastPublicTurnCommand,
  lastPublicTurnMessage,
  openAgentJobs,
  openAgentWorktrees,
  PluginContext,
  publicTurnItems,
  Sessions,
  Storage,
  Worktrees,
} = await import("@chatgpt-mod/sdk")
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the simulator defaults to an ordinary chat and creates no child or checkout", async () => {
  const sim = createCodexSimulator()
  const host = await sim.spawn()
  try {
    const sessions = host.core.sessions.service
    expect(sessions.spawnChild).toBeUndefined()
    expect(sessions.startReadOnlyWorktreeTurn).toBeUndefined()
    expect((await Effect.runPromise(sessions.createProtected("chat"))).status).toBe("blocked")
    expect(sim.server.created).toEqual([])
    expect(sim.trees.active()).toEqual([])
    expect(sim.server.turns).toEqual([])
  } finally {
    await host.close()
  }
  expect(document.body.childElementCount).toBe(0)
})

test.each([true, false])(
  "opening discussion respects strict mode (%s) and reservation",
  async (strict) => {
    const sim = createCodexSimulator({
      allowProtectedSession: strict,
      allowGuardedSession: !strict,
    })
    const host = await sim.spawn()
    try {
      const sessions = host.core.sessions.service
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const create = strict ? sessions.createProtected : sessions.createGuarded
            if (!create) throw new Error("Missing session mode")
            const { chatId } = yield* create("chat")
            const sent = yield* Effect.result(sessions.startTurn(chatId, "Discuss the project"))
            expect(sent._tag).toBe(strict ? "Failure" : "Success")
            if (!strict) sim.server.finish(chatId, "Here is the plan")
            yield* sessions.requireDelegation(chatId)
            yield* sessions.protection(chatId)
            yield* Effect.flip(sessions.startTurn(chatId, "Another turn"))
            expect(sim.server.turns).toHaveLength(strict ? 0 : 1)
            expect(sim.server.created).toEqual([chatId])
          }),
        ),
      )
    } finally {
      await host.close()
    }
  },
)

test("a guarded session refuses excess threads until a cold resume, scoped to this parent", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const host = await sim.spawn()
  try {
    const sessions = host.core.sessions.service
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          if (!sessions.createGuarded || !sessions.resumeGuarded) throw new Error("Missing guard")
          const { chatId } = yield* sessions.createGuarded("chat", { maxConcurrentThreads: 1 })
          yield* sessions.requireDelegation(chatId)
          yield* sessions.protection(chatId)
          yield* sessions.requestAgent(chatId)
          yield* sessions.requestAgent(chatId)
          expect(sim.server.created).toHaveLength(2)
          expect(sim.server.thread(chatId).turns.at(-1)?.items.at(-1)).toMatchObject({
            kind: "agent-call",
            status: "failed",
            receiverThreadIds: [],
          })
          sim.server.unload(chatId)
          yield* sessions.resumeGuarded(chatId)
          yield* sessions.requestAgent(chatId)
          expect(sim.server.created).toHaveLength(3)
          expect(sim.server.threadCapacity("chat")).toBeUndefined()
        }),
      ),
    )
  } finally {
    await host.close()
  }
})

test("archiving frees no place, a reload at rest frees them all without stopping a child", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const host = await sim.spawn()
  try {
    const sessions = host.core.sessions.service
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          if (!sessions.createGuarded || !sessions.recycleGuarded) throw new Error("Missing reload")
          const { chatId } = yield* sessions.createGuarded("chat", { maxConcurrentThreads: 2 })
          yield* sessions.requireDelegation(chatId)
          yield* sessions.protection(chatId)
          yield* sessions.requestAgent(chatId)
          yield* sessions.requestAgent(chatId)
          const [first, second] = sim.server.created.slice(1)
          if (first === undefined || second === undefined) throw new Error("Missing children")
          yield* sessions.startTurn(first, "long task")
          yield* sessions.archive(second)
          yield* sessions.requestAgent(chatId)
          expect(sim.server.created).toHaveLength(3)
          expect(sim.server.usedPlaces(chatId)).toBe(2)
          expect((yield* sessions.recycleGuarded(chatId)).status).toBe("guarded")
          expect(sim.server.recycled).toEqual([chatId])
          expect(sim.server.usedPlaces(chatId)).toBe(0)
          expect(sim.server.thread(first).status.type).toBe("active")
          yield* sessions.requestAgent(chatId)
          expect(sim.server.created).toHaveLength(4)
          expect(sim.server.threadCapacity(chatId)).toBe(2)
        }),
      ),
    )
  } finally {
    await host.close()
  }
})

test("a root in a discussion turn cannot be reloaded", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const host = await sim.spawn()
  try {
    const sessions = host.core.sessions.service
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { createGuarded, recycleGuarded, startGuardedDiscussion } = sessions
          if (!createGuarded || !recycleGuarded || !startGuardedDiscussion)
            throw new Error("Missing reload")
          const { chatId } = yield* createGuarded("chat", { maxConcurrentThreads: 2 })
          yield* startGuardedDiscussion(chatId, "Où en est le projet ?")
          yield* sessions.requireDelegation(chatId)
          yield* sessions.protection(chatId)
          const error = yield* Effect.flip(recycleGuarded(chatId))
          expect(error.reason).toBe("unavailable")
          expect(sim.server.recycled).toEqual([])
        }),
      ),
    )
  } finally {
    await host.close()
  }
})

for (const mode of ["guarded", "protected"] as const) {
  test(`a ${mode} parent can assign a read-only checkout and later start a writable turn`, async () => {
    const sim = createCodexSimulator({
      allowWorktrees: true,
      allowProtectedSession: mode === "protected",
      allowGuardedSession: mode === "guarded",
    })
    const host = await sim.spawn()
    const sessions = host.core.sessions.service
    const read = { worktree: true, readOnly: true }
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const create = mode === "guarded" ? sessions.createGuarded : sessions.createProtected
          if (!create) throw new Error("Missing session capability")
          const { chatId } = yield* create("chat")
          const scope = { projectId: "project", chatId }
          yield* sessions.requireDelegation(chatId)
          expect((yield* sessions.protection(chatId)).status).toBe(mode)
          const jobs = yield* openAgentJobs(scope)
          const trees = yield* openAgentWorktrees(scope)
          const { id } = yield* jobs.spawnAgent("request-1")
          const checkout = yield* trees.acquire(id, "copy-1")
          const { startReadOnlyWorktreeTurn, ...legacy } = sessions
          expect(startReadOnlyWorktreeTurn).toBeDefined()
          const unsupported = yield* openAgentJobs(scope).pipe(
            Effect.provideService(Sessions, legacy),
          )
          expect(
            yield* Effect.flip(unsupported.dispatch("read-1", id, "inspect", read)),
          ).toMatchObject({
            reason: "Unavailable",
          })
          expect(yield* jobs.read("read-1")).toBeUndefined()
          const readTurn = jobs.dispatch("read-1", id, "inspect", read)
          const receipt = yield* readTurn
          expect(receipt.readOnly).toBe(true)
          expect(yield* readTurn).toEqual(receipt)
          expect(sim.server.turns).toMatchObject([
            { threadId: id, cwd: checkout.cwd, readOnly: true },
          ])
          yield* jobs.steer("read-1", "focus")
          expect(sim.server.steering[0]?.readOnly).toBe(true)
          expect(() => {
            sim.trees.dirty(id)
          }).toThrow("Read-only")
          expect(() => {
            sim.trees.commit(id, "1234567")
          }).toThrow("Read-only")
          const { turn } = sim.server.finish(id, "done")
          yield* jobs.observe("read-1", id, turn)
          expect((yield* jobs.read("read-1"))?.readOnly).toBe(true)
          sim.server.unload(id)
          const resumed = yield* sessions.resume(id, { excludeTurns: true })
          expect(resumed.thread.turns).toEqual([])
          expect(resumed.thread.id).toBe(id)
          expect((yield* sessions.listTurns(id)).data[0]?.id).toBe(turn.id)
          expect(sim.server.turns).toHaveLength(1)
          yield* Effect.flip(sessions.resume(id))
          const writeOptions = mode === "guarded" ? { worktree: true } : undefined
          yield* jobs.dispatch("write-2", id, "write", writeOptions)
          expect(sim.server.turns[1]).toMatchObject({
            threadId: id,
            cwd: checkout.cwd,
            readOnly: false,
          })
          sim.trees.dirty(id)
          sim.server.finish(id, "done")
          yield* Effect.flip(jobs.dispatch("dirty", id, "inspect", read))
          sim.trees.dirty(id, false)
          sim.server.loseNextReply("startTurn")
          const lost = jobs.dispatch("lost", id, "inspect", read)
          yield* Effect.flip(lost)
          yield* Effect.flip(lost)
          expect(() => {
            sim.trees.dirty(id)
          }).toThrow("Read-only")
          expect(sim.server.turns).toHaveLength(3)
        }).pipe(
          Effect.provideService(Sessions, sessions),
          Effect.provideService(Worktrees, host.core.worktrees),
          Effect.provideService(Storage, host.core.storage),
          Effect.provideService(PluginContext, {
            id: "demo",
            name: "Demo",
            publish: () => Effect.void,
          }),
          Effect.scoped,
        ),
      )
    } finally {
      await host.close()
    }
  })
}

test("an unrelated plugin receives only real host events while loaded, and the next host can read the prior turn", async () => {
  const sim = createCodexSimulator({ chatId: "draft" })
  const history: string[] = []
  const plugin = definePlugin({
    id: "collector",
    name: "Collector",
    inject: [Sessions],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const sessions = yield* Sessions
        yield* sessions.onEvent((event) => {
          if (event.kind === "turn-completed") history.push(event.turn.id)
        })
      }),
  })
  const first = await sim.spawn(plugin)
  try {
    expect(first.statuses[0]?.state).toBe("active")
    const sessions = first.core.sessions.service
    const turn = await Effect.runPromise(sessions.startTurn("draft", "Read this note"))
    expect(sim.server.thread("draft").status.type).toBe("active")
    await Effect.runPromise(Effect.flip(sessions.steerTurn("draft", "another", "wrong")))
    await Effect.runPromise(sessions.steerTurn("draft", turn.id, "use French"))
    expect(sim.server.steering.map((entry) => entry.text)).toEqual(["use French"])
    await first.finish("draft", "Première réponse")
    expect(history).toEqual([turn.id])
    expect(() => sim.server.finish("draft", "duplicate")).toThrow()
  } finally {
    await first.close()
  }
  const next = await sim.spawn()
  try {
    const sessions = next.core.sessions.service
    const previous = await Effect.runPromise(sessions.listTurns("draft"))
    expect(previous.data[0]?.status).toBe("completed")
    await Effect.runPromise(sessions.startTurn("draft", "another"))
    await next.finish("draft", "finished")
    expect(history).toHaveLength(1)
    expect(sim.server.turns).toHaveLength(2)
  } finally {
    await next.close()
  }
})

test("a simulated session exposes ordered public turn items with command output redacted", async () => {
  const sim = createCodexSimulator()
  const host = await sim.spawn()
  const sessions = host.core.sessions.service
  const command = {
    kind: "command",
    id: "first-run",
    command: "runner -- bun test",
    logicalCommand: "bun test",
    status: "completed",
    exitCode: 0,
    output: "private command output",
  } as const
  const last = { ...command, id: "last-run", status: "failed", exitCode: 1 }
  const reply = { kind: "agent-message", id: "reply", text: "  Summary  " } as const
  const { logicalCommand: _, ...plain } = last
  const plainCommand = { ...plain, id: "plain", command: "pwd" }
  try {
    const active = await Effect.runPromise(sessions.startTurn("chat", "private prompt"))
    expect(lastPublicTurnMessage(active)).toBeUndefined()
    await host.finish("chat", {
      items: [
        command,
        { kind: "agent-message", id: "note", text: "Working" },
        { kind: "reasoning", id: "reason", summary: "private reasoning" },
        last,
        { kind: "user-message", id: "prompt", text: "private prompt" },
        reply,
        plainCommand,
      ],
    })
    const {
      data: [turn],
    } = await Effect.runPromise(sessions.listTurns("chat"))
    if (!turn) throw new Error("Missing simulated turn")
    expect([...publicTurnItems(turn)]).toStrictEqual([
      { ...command, output: null },
      { kind: "agent-message", id: "note", text: "Working" },
      { ...last, output: null },
      reply,
      { ...plainCommand, output: null },
    ])
    expect(lastPublicTurnMessage(turn)).toStrictEqual(reply)
    expect(lastPublicTurnCommand(turn, command.command)).toStrictEqual({ ...last, output: null })
    expect(lastPublicTurnCommand(turn, command.logicalCommand)).toStrictEqual({
      ...last,
      output: null,
    })
    expect(lastPublicTurnCommand(turn, "BUN TEST")).toBeUndefined()
  } finally {
    await host.close()
  }
})

test("simulated branches are exclusive, retain revisions and cannot be freed while dirty", () => {
  const { trees } = createCodexSimulator()
  const request = {
    _tag: "Acquire",
    plugin: "collector",
    projectId: "project",
    chatId: "chat",
    agentId: "worker",
    key: "index",
  } as const
  const run = (patch: { _tag?: "Acquire" | "Release"; agentId?: string; chatId?: string }) =>
    Effect.runSync(trees.service.execute({ ...request, ...patch }))
  expect(run({})).toEqual({ _tag: "Error", code: "PermissionDenied" })
  trees.authorize(true)
  expect(run({})._tag).toBe("Ready")
  expect(run({ agentId: "other" })).toEqual({ _tag: "Error", code: "Conflict" })
  trees.dirty("worker")
  expect(run({ _tag: "Release" })).toEqual({ _tag: "Error", code: "Dirty" })
  trees.commit("worker", "1234567")
  expect(run({ _tag: "Release", chatId: "alien" })).toEqual({ _tag: "Error", code: "Conflict" })
  expect(run({ _tag: "Release" })._tag).toBe("Released")
  expect(run({ agentId: "other" })._tag).toBe("Ready")
  expect(trees.head("other")).toBe("1234567")
  expect(trees.released).toEqual(["worker"])
})
