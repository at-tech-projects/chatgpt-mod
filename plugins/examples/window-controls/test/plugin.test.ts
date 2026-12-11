import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-window-controls"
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

const pinned = (core: ReturnType<typeof testCore>) => {
  const state = core.window.state("current").get()
  return state.status === "ready" && state.value?.alwaysOnTop === true
}

test("the caption bar button and Ctrl+Alt+T keep the window on top, then release it", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const button = core.anchor("window.caption-bar")?.querySelector("button")
  expect(button?.getAttribute("aria-pressed")).toBe("false")
  await act(async () => {
    button?.click()
    await Promise.resolve()
  })
  expect(pinned(core)).toBe(true)
  expect(button?.getAttribute("aria-pressed")).toBe("true")
  await act(async () => {
    expect(core.shortcuts.press("mod+alt+t")).toBe(true)
    await Promise.resolve()
  })
  expect(pinned(core)).toBe(false)
  expect(core.window.actions.map((entry) => entry.action)).toEqual([
    { type: "set-always-on-top", value: true },
    { type: "set-always-on-top", value: false },
  ])
  await close()
  expect(core.shortcuts.registered()).toEqual([])
})

test("without the native bridge the button is not shown and the plugin stays active", async () => {
  const core = testCore({ native: false })
  const { statuses, close } = await core.start(plugin)
  expect(statuses.map((status) => status.state)).toEqual(["active"])
  expect(core.anchor("window.caption-bar")?.querySelector("button")).toBeNull()
  await close()
})
