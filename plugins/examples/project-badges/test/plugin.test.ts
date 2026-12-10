import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-project-badges"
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

const chat = (id: string, projectId: string | null) => ({
  id,
  title: id,
  projectId,
  cwd: "/",
  updatedAt: 1,
  running: false,
  model: null,
})

test("each project row shows how many recent chats it has", async () => {
  const core = testCore({
    instances: { "sidebar.project-row": [{ projectId: "p1" }, { projectId: "p2" }] },
  })
  const { close } = await core.start(plugin)
  act(() => {
    core.workspace.chats.set({
      status: "ready",
      value: [chat("a", "p1"), chat("b", "p1"), chat("c", null)],
    })
  })
  expect(core.anchors("sidebar.project-row").map((row) => row.textContent)).toEqual(["2", ""])
  await close()
})
