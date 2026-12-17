import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Add · Menu d’ajout · " + theme, async ({ page }, info) => {
    await mount(page, "ready", theme)
    const open = page.getByRole("button", { name: "Ajouter", exact: true })
    await open.click()
    await capture(page.getByRole("menuitem", { name: "Nouveau ticket", exact: true }), info, {
      reopen: open,
    })
  })
}
