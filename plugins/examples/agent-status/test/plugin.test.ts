import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { nextEffort, plugin } from "@chatgpt-mod/plugin-example-agent-status"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the title bar shows model and effort, and a click asks for the next effort", async () => {
  expect(nextEffort(["low", "high"], "high")).toBe("low")
  expect(nextEffort([], "high")).toBeNull()
  const core = testCore()
  const { close } = await core.start(plugin)
  expect(core.anchor("window.title-bar")?.textContent).toBe("")
  act(() => {
    core.agent.models.set([
      {
        id: "gpt-5",
        name: "GPT-5",
        efforts: ["low", "medium", "high"],
        defaultEffort: "medium",
        speeds: [],
      },
    ])
    core.agent.current.set({
      chatId: "c1",
      settings: { model: "gpt-5", effort: "medium", speed: null, approval: null, sandbox: null },
    })
  })
  const button = core.anchor("window.title-bar")?.querySelector("button")
  expect(button?.textContent).toBe("gpt-5 · medium")
  act(() => {
    button?.click()
  })
  expect(core.agent.updates).toEqual([{ effort: "high" }])
  expect(button?.textContent).toBe("gpt-5 · high")
  act(() => {
    core.conversation.set({ chatId: "c1", running: true, lastTurn: null, items: [] })
  })
  expect(core.anchor("window.title-bar")?.querySelector("button")?.getAttribute("aria-busy")).toBe(
    "true",
  )
  await close()
})
