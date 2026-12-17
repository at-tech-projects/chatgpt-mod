import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Refinement · Fiche du besoin · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)
    const open = page.getByRole("button", { name: "Affiner un besoin", exact: true })
    await open.click()
    await capture(page.getByRole("dialog", { name: "Affiner un besoin", exact: true }), info, {
      reopen: open,
    })
  })
}
