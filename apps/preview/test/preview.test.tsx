import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/preview"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { iconNames, INTENT_COLORS } from "@chatgpt-mod/ui"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"

import { Gallery } from "../src/gallery.tsx"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the gallery has a tab per part of the design system", async () => {
  const view = render(<Gallery />)
  const tabs = view.getAllByRole("tab").map((tab) => tab.textContent)
  expect(tabs).toEqual(["Jetons", "Icônes", "Boutons", "Champs", "Calques", "Listes", "Fidélité"])
  expect(view.getByRole("region", { name: "Intentions" })).toBeDefined()
  await userEvent.setup({ document }).click(view.getByRole("tab", { name: "Icônes" }))
  expect(view.getAllByRole("figure")).toHaveLength(iconNames.length)
})

test("the buttons tab shows every color in every variant", () => {
  const view = render(<Gallery initialTab="buttons" />)
  const matrix = view.getByRole("region", { name: "Couleurs × variantes" })
  expect(within(matrix).getAllByRole("button")).toHaveLength(INTENT_COLORS.length * 4)
})

test("the fidelity tab rebuilds the Codex Settings rows with labelled controls", () => {
  const view = render(<Gallery initialTab="fidelity" />)
  expect(view.getByRole("combobox", { name: "Shell" }).textContent).toBe("PowerShell")
  expect(view.getByRole("switch", { name: "Affichage complet par défaut" })).toBeDefined()
})

const SHORTCUT = "{Control>}{Alt>}{Shift>}D{/Shift}{/Alt}{/Control}"

test("the navigation entry opens the gallery in a full view tab", async () => {
  const core = testCore()
  const { statuses, close } = await core.start(plugin)
  expect(statuses[0]?.state).toBe("active")
  expect(core.tabs.destinations()).toEqual(["Design system"])
  await core.tabs.navigate("Design system")
  expect(core.tabs.view()).toMatchObject({ active: "design-preview/design-system", fullView: true })
  expect(
    core.tabs.tab("design-preview/design-system")?.querySelector("[role=tablist]"),
  ).not.toBeNull()
  await close()
  expect(core.tabs.destinations()).toEqual([])
})

test("Ctrl+Alt+Shift+D opens the gallery tab in full view, then closes it", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const user = userEvent.setup({ document })
  await act(async () => {
    await user.keyboard(SHORTCUT)
  })
  expect(core.tabs.view()).toMatchObject({ active: "design-preview/design-system", fullView: true })
  await act(async () => {
    await user.keyboard(SHORTCUT)
  })
  expect(core.tabs.view().tabs).toEqual([])
  await close()
})

test("without tabs, Ctrl+Alt+Shift+D opens the gallery in a sheet; Escape closes it", async () => {
  const core = testCore({ unsupported: ["tabs"] })
  const { statuses, close } = await core.start(plugin)
  expect(statuses[0]?.state).toBe("active")
  const overlay = core.anchor("app.overlay")
  if (overlay === null) throw new Error("nothing mounted on the overlay")
  const sheet = () => within(overlay).queryByRole("dialog", { name: "Design system" })
  expect(sheet()).toBeNull()
  await userEvent.setup({ document }).keyboard(SHORTCUT)
  const dialog = sheet()
  expect(dialog?.querySelector("[role=tablist]")).not.toBeNull()
  if (dialog !== null) fireEvent.keyDown(dialog, { key: "Escape" })
  expect(sheet()).toBeNull()
  await close()
  expect(core.anchor("app.overlay")).toBeNull()
})

test("the plugin stays active when the overlay anchor is unsupported", async () => {
  const core = testCore({ unsupported: ["app.overlay"] })
  const { statuses, close } = await core.start(plugin)
  expect(statuses[0]?.state).toBe("active")
  await close()
})
