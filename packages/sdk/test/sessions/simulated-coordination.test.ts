import { afterAll, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the simulated coordination falls back once, remembers the model and honours an explicit one", async () => {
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
            sim.server.coordination.attempts.map(({ model, failed }) => [model, failed]),
          ).toEqual([
            ["strict", true],
            ["tolerant", false],
            ["tolerant", false],
            ["strict", true],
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
