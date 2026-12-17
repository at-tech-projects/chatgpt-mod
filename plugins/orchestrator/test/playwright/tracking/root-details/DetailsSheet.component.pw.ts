import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("DetailsSheet · Fiche du ticket · " + theme, async ({ page }, info) => {
    await mount(page, "root", theme)
    await page.getByRole("button", { name: "Déplier le pilotage", exact: true }).click()
    await page.getByRole("button", { name: "Voir la fiche", exact: true }).click()
    await capture(page.getByRole("dialog", { name: "Fiche du ticket", exact: true }), info)
  })
}
