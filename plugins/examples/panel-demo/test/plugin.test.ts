import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-panel"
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

test("the title bar button opens the project list in a side panel", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  act(() => {
    core.workspace.projects.set({
      status: "ready",
      value: [{ id: "p1", name: "Alpha", roots: [] }],
    })
  })
  await act(async () => {
    core.anchor("window.title-bar")?.querySelector("button")?.click()
    await Promise.resolve()
  })
  expect(core.panel("example-panel/projects")?.textContent).toBe("Alpha")
  await close()
})
