import { afterAll, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-turn-notifier"
import { Conversation } from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("a completed or failed turn shows a notification", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  core.emit(Conversation.TurnCompleted, {
    chatId: "c",
    turnId: "t",
    status: "completed",
    error: null,
    durationMs: 4200,
  })
  core.emit(Conversation.TurnCompleted, {
    chatId: "c",
    turnId: "u",
    status: "failed",
    error: "quota",
    durationMs: null,
  })
  await Effect.runPromise(Effect.sleep("5 millis"))
  expect(core.notices).toEqual([
    { title: "Tour terminé", description: "4 s", tone: "success" },
    { title: "Tour interrompu", description: "quota", tone: "warning" },
  ])
  await close()
})
