import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("DraftControls · Brouillon local · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    await page.getByRole("button", { name: "Modifier le ticket", exact: true }).click()
    await page.getByRole("button", { name: "Garder un brouillon", exact: true }).click()
    await capture(page.getByRole("button", { name: "Reprendre le brouillon", exact: true }), info)
  })
}
