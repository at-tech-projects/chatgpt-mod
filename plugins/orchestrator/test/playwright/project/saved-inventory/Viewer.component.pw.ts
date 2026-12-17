import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Viewer · Diff de la sauvegarde · " + theme, async ({ page }, info) => {
    await mount(page, "saved", theme)
    await page.getByRole("radio", { name: "Copies de travail", exact: true }).click()
    await page.getByRole("button", { name: "Voir les modifications", exact: true }).click()
    await capture(page.getByRole("dialog", { name: "Modifications conservées", exact: true }), info)
  })
}
