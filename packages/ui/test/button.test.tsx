import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { Button, colorTokens, cssVar } from "@chatgpt-mod/ui"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { cleanup, render } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  cleanup()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("a button reports clicks and exposes its tone", async () => {
  const clicks: Array<string> = []
  const view = render(
    <Button
      tone="primary"
      onClick={() => {
        clicks.push("save")
      }}
    >
      Save
    </Button>,
  )
  const button = view.getByRole("button", { name: "Save" })
  await userEvent.setup({ document }).click(button)
  expect(clicks).toEqual(["save"])
  expect(button.dataset["tone"]).toBe("primary")
  expect(button.getAttribute("type")).toBe("button")
})

test("tokens resolve to Codex CSS variables", () => {
  expect(cssVar(colorTokens.textTertiary)).toBe("var(--color-text-tertiary)")
  expect(cssVar(colorTokens.border, "#ccc")).toBe("var(--color-border, #ccc)")
})
