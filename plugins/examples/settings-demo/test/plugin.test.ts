import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-settings"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, within } from "@testing-library/react"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the generated settings section edits the plugin's persisted settings", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const section = core.anchor("settings.section")
  if (section === null) throw new Error("no settings section")
  const view = within(section)
  expect(view.getByLabelText<HTMLInputElement>("Salutation").value).toBe("Bonjour")
  act(() => {
    view.getByRole("switch").click()
  })
  expect(core.stored.get("example-settings/enabled")).toBe("false")
  const tone = view.getByLabelText<HTMLSelectElement>("Ton")
  expect([...tone.options].map((option) => option.textContent)).toEqual(["Formel", "Détendu"])
  await close()
})
