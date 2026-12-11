import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-tab"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, within } from "@testing-library/react"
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

const changes = { id: "changes", title: "Modifications", plugin: null, closable: true }

test("the navigation entry opens the notes tab in full view; its text is persisted", async () => {
  const core = testCore({ appTabs: [changes] })
  const { close } = await core.start(plugin)
  expect(core.tabs.destinations()).toEqual(["Notes"])
  await core.tabs.navigate("Notes")
  expect(core.tabs.view()).toMatchObject({ active: "example-tab/notes", fullView: true })
  const tab = core.tabs.tab("example-tab/notes")
  if (tab === null) throw new Error("the notes tab is not open")
  await userEvent.setup({ document }).type(within(tab).getByLabelText("Notes"), "À relire")
  expect(core.stored.get("example-tab/notes")).toBe('"À relire"')
  await close()
})

test("the notes tab lists the chat's tabs and closes the app's own", async () => {
  const core = testCore({ appTabs: [changes] })
  const { close } = await core.start(plugin)
  await core.tabs.navigate("Notes")
  const list = within(core.tabs.tab("example-tab/notes") ?? document.body).getByRole("list", {
    name: "Onglets du chat",
  })
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.firstChild?.textContent),
  ).toEqual(["Modifications", "Notes"])
  await act(async () => {
    within(list).getAllByRole("button", { name: "Fermer" })[0]?.click()
    await Promise.resolve()
  })
  expect(core.tabs.view().tabs.map((tab) => tab.id)).toEqual(["example-tab/notes"])
  await close()
})

test("the plugin stays active where the app has no tabs", async () => {
  const core = testCore({ unsupported: ["tabs"] })
  const { statuses, close } = await core.start(plugin)
  expect(statuses[0]?.state).toBe("active")
  await core.tabs.navigate("Notes")
  expect(core.tabs.tab("example-tab/notes")).toBeNull()
  await close()
})
