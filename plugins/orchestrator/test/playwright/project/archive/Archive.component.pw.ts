import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Archive · Archivage · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    await page.getByRole("button", { name: "Retirer du suivi", exact: true }).click()
    await capture(page.getByRole("dialog", { name: "Retirer du suivi ?", exact: true }), info)
  })
}
