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

test("a completed or failed user turn shows a notification, auxiliary turns do not", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const turn = {
    chatId: "c",
    turnId: "t",
    status: "completed",
    error: null,
    durationMs: 4200,
    origin: "user",
    active: false,
  } as const
  core.emit(Conversation.TurnCompleted, turn)
  core.emit(Conversation.TurnCompleted, { ...turn, chatId: "title", origin: "auxiliary" })
  core.emit(Conversation.TurnCompleted, {
    ...turn,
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
