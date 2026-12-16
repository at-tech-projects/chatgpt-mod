import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Content · Fiche du besoin · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await capture(page.getByRole("button", { name: "Enregistrer la fiche", exact: true }), info)
  })
}
