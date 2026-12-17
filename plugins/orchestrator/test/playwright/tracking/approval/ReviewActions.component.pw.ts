import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ReviewActions · Relecture · " + theme, async ({ page }, info) => {
    await mount(page, "approval", theme)
    await page.getByRole("button", { name: "Relire la spécification", exact: true }).click()
    await capture(page.getByRole("button", { name: "Valider", exact: true }), info)
  })
}
