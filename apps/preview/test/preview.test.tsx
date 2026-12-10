import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/preview"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { cleanup, render } from "@testing-library/react"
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

test("the gallery lists every button tone and color token", () => {
  const view = render(<Gallery />)
  expect(view.getAllByRole("button").map((button) => button.textContent)).toEqual([
    "primary",
    "secondary",
    "ghost",
  ])
  expect(view.getByText("--color-text-tertiary")).toBeDefined()
})

test("Ctrl+Alt+Shift+D toggles the preview overlay", async () => {
  const core = testCore()
  const { statuses, close } = await core.start(plugin)
  expect(statuses[0]?.state).toBe("active")
  const overlay = () => core.anchor("app.overlay")?.querySelector("aside")
  expect(overlay()).toBeNull()
  await userEvent.setup({ document }).keyboard("{Control>}{Alt>}{Shift>}D{/Shift}{/Alt}{/Control}")
  expect(overlay()?.querySelectorAll("button")).toHaveLength(3)
  await close()
  expect(core.anchor("app.overlay")).toBeNull()
})
