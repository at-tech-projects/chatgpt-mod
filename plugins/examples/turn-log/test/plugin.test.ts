import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-turn-log"
import { Conversation } from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect } from "effect"

const tick = () =>
  act(async () => {
    await Effect.runPromise(Effect.sleep("5 millis"))
  })

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the panel lists prompts and turns, newest first", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  core.emit(Conversation.PromptSubmitted, { chatId: "c1", text: "Salut", attachments: 0 })
  core.emit(Conversation.TurnStarted, {
    chatId: "c1",
    turnId: "turn-abcdef",
    status: "running",
    error: null,
    durationMs: null,
  })
  core.emit(Conversation.TurnCompleted, {
    chatId: "c1",
    turnId: "turn-abcdef",
    status: "completed",
    error: null,
    durationMs: 42,
  })
  await tick()
  act(() => {
    core.anchor("window.title-bar")?.querySelector("button")?.click()
  })
  await tick()
  const items = [...(core.panel("example-turn-log/turn-log")?.querySelectorAll("li") ?? [])].map(
    (li) => li.textContent,
  )
  expect(items).toEqual([
    "tour completed en 42 ms",
    "tour démarré (abcdef)",
    "prompt envoyé : « Salut »",
  ])
  await close()
})
