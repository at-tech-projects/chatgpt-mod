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

test("the panel lists the chat on screen and its prompts and user turns, newest first", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  core.showChat("thread-123456")
  const scope = { origin: "user", active: true } as const
  core.emit(Conversation.PromptSubmitted, { chatId: "c1", text: "Salut", attachments: 0, ...scope })
  const turn = {
    chatId: "c1",
    turnId: "turn-abcdef",
    status: "running",
    error: null,
    durationMs: null,
    ...scope,
  } as const
  core.emit(Conversation.TurnStarted, turn)
  core.emit(Conversation.TurnStarted, { ...turn, chatId: "title", origin: "auxiliary" })
  core.emit(Conversation.TurnStarted, { ...turn, chatId: "c2", active: false })
  core.emit(Conversation.TurnCompleted, {
    ...turn,
    status: "completed",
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
    "chat affiché : 123456",
  ])
  await close()
})
