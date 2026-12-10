import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-project-filter"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { within } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const sidebar = [
  {
    project: { id: "p1", name: "Alpha" },
    chats: [
      { id: "c1", title: "Fix login bug" },
      { id: "c2", title: "Write docs" },
    ],
  },
  { project: { id: "p2", name: "Bêta" }, chats: [{ id: "c3", title: "Plan release" }] },
]

const start = async () => {
  const core = testCore({ sidebar })
  const { statuses, close } = await core.start(plugin)
  const header = core.anchor("sidebar.projects-header")
  if (header === null) throw new Error("nothing mounted above the projects")
  return { core, status: statuses[0], field: within(header).getByRole("searchbox"), close }
}

test("typing filters projects by name and chats by title, accents ignored", async () => {
  const { core, status, field, close } = await start()
  expect(status?.state).toBe("active")
  const user = userEvent.setup({ document })

  await user.type(field, "beta")
  expect(core.visibleSidebar()).toEqual(["Bêta", "Plan release"])

  await user.clear(field)
  await user.type(field, "docs")
  expect(core.visibleSidebar()).toEqual(["Alpha", "Write docs"])

  await user.type(field, "{Escape}")
  expect(core.visibleSidebar()).toHaveLength(5)
  await close()
})

test("the query persists as a plugin setting and filters vanish on unload", async () => {
  const { core, field, close } = await start()
  await userEvent.setup({ document }).type(field, "plan")
  expect(core.stored.get("project-filter/query")).toBe('"plan"')
  expect(core.visibleSidebar()).toEqual(["Bêta", "Plan release"])
  await close()
  expect(core.visibleSidebar()).toHaveLength(5)
})

test("Ctrl+Shift+F focuses the field", async () => {
  const { field, close } = await start()
  await userEvent.setup({ document }).keyboard("{Control>}{Shift>}F{/Shift}{/Control}")
  expect(document.activeElement).toBe(field)
  await close()
})
