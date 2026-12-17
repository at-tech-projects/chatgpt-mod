import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Launch · Préparer un lot · " + theme, async ({ page }, info) => {
    await mount(page, "ready", theme)
    await page.getByRole("button", { name: "Ajouter", exact: true }).click()
    await page.getByRole("menuitem", { name: "Préparer un lot", exact: true }).click()
    await capture(page.getByRole("button", { name: "Sélectionner des tickets", exact: true }), info)
  })
}
