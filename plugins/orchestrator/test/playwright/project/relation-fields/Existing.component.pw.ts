import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Existing · Éditeur et fichiers · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    await page.getByRole("button", { name: "Modifier le ticket", exact: true }).click()
    await capture(page.getByRole("heading", { name: "Parent", exact: true }), info)
  })
}
