import { afterAll, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the simulated coordination renews without tool output, then with the next model, and honours an explicit one", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  sim.server.coordination.models.splice(0, Infinity, "strict", "tolerant")
  sim.server.coordination.failing.add("strict")
  const host = await sim.spawn()
  try {
    const sessions = host.core.sessions.service
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { createGuarded, listCoordinationModels } = sessions
          if (!createGuarded || !listCoordinationModels) throw new Error("Missing coordination")
          expect(yield* listCoordinationModels).toEqual(["strict", "tolerant"])
          const { chatId } = yield* createGuarded("chat")
          yield* sessions.requireDelegation(chatId)
          yield* sessions.protection(chatId)
          yield* sessions.requestAgent(chatId)
          yield* sessions.requestAgent(chatId)
          const refused = yield* sessions.requestAgent(chatId, { coordinationModel: "strict" })
          expect(
            sim.server.coordination.attempts.map(({ model, channel, failed }) => [
              model,
              channel,
              failed,
            ]),
          ).toEqual([
            ["strict", "output", true],
            ["strict", "instructions", true],
            ["tolerant", "instructions", false],
            ["tolerant", "instructions", false],
            ["strict", "instructions", true],
          ])
          expect(sim.server.thread(chatId).status.type).toBe("systemError")
          expect(sim.server.thread(chatId).turns.at(-1)?.id).toBe(refused.id)
          expect((yield* sessions.protection(chatId)).reason).toContain("tolerant")
          expect(sim.server.created).toHaveLength(3)
        }),
      ),
    )
  } finally {
    await host.close()
  }
})

test("a model that rejects the tool output keeps its place and creates through the turn instructions", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  sim.server.coordination.models.splice(0, Infinity, "sonnet", "other")
  sim.server.coordination.rejectsOutput.add("sonnet")
  const host = await sim.spawn()
  try {
    const sessions = host.core.sessions.service
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          if (!sessions.createGuarded) throw new Error("Missing coordination")
          const { chatId } = yield* sessions.createGuarded("chat")
          yield* sessions.requireDelegation(chatId)
          yield* sessions.protection(chatId)
          const created = yield* sessions.requestAgent(chatId)
          yield* sessions.requestAgent(chatId)
          expect(
            sim.server.coordination.attempts.map(({ model, channel }) => model + "/" + channel),
          ).toEqual(["sonnet/output", "sonnet/instructions", "sonnet/instructions"])
          // Without tool output, the turn holds only the creation call.
          expect(
            sim.server.thread(chatId).turns.find(({ id }) => id === created.id)?.items,
          ).toMatchObject([{ kind: "agent-call", tool: "spawnAgent", status: "completed" }])
          expect((yield* sessions.protection(chatId)).reason).toContain("consignes du tour")
          // The guarded root and its two children.
          expect(sim.server.created).toHaveLength(3)
        }),
      ),
    )
  } finally {
    await host.close()
  }
})

test("behind a proxy or another provider, the first request already goes through the turn instructions", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  sim.server.coordination.models.splice(0, Infinity, "sonnet")
  sim.server.coordination.rejectsOutput.add("sonnet")
  // opencodex keeps the built-in provider's name behind openai_base_url.
  sim.server.coordination.openaiBaseUrl = "http://127.0.0.1:10100/v1"
  const host = await sim.spawn()
  try {
    const sessions = host.core.sessions.service
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          if (!sessions.createGuarded) throw new Error("Missing coordination")
          const { chatId } = yield* sessions.createGuarded("chat")
          yield* sessions.requireDelegation(chatId)
          expect((yield* sessions.protection(chatId)).reason).toContain("consignes du tour")
          yield* sessions.requestAgent(chatId)
          sim.server.coordination.openaiBaseUrl = null
          sim.server.coordination.provider = "anthropic"
          yield* sessions.requestAgent(chatId)
          expect(
            sim.server.coordination.attempts.map(({ model, channel, failed }) => [
              model,
              channel,
              failed,
            ]),
          ).toEqual([
            ["sonnet", "instructions", false],
            ["sonnet", "instructions", false],
          ])
          expect(sim.server.created).toHaveLength(3)
        }),
      ),
    )
  } finally {
    await host.close()
  }
})
