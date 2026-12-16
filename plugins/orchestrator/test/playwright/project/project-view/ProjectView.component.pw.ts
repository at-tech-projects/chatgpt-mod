import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ProjectView · Copies de travail · " + theme, async ({ page }, info) => {
    await mount(page, "navigation", theme)
    await page.getByRole("radio", { name: "Copies de travail", exact: true }).click()
    await capture(page.getByRole("radiogroup", { name: "Détails du projet", exact: true }), info)
  })
}
