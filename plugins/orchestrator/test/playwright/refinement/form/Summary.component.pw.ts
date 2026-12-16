import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Summary · Fiche en pause · " + theme, async ({ page }, info) => {
    await mount(page, "paused", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await capture(page.getByText("Fiche en pause", { exact: true }), info)
  })
}
