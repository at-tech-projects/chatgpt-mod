import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Row · Découpage et prérequis · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)
    await page.getByRole("button", { name: "Examiner le découpage", exact: true }).click()
    await capture(page.getByRole("checkbox", { name: "Retenir le résultat 1", exact: true }), info)
  })
}
