import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("DraftActions · Pilotage déplié · " + theme, async ({ page }, info) => {
    await mount(page, "root", theme)
    await page.getByRole("button", { name: "Déplier le pilotage", exact: true }).click()
    await capture(page.getByRole("button", { name: "Créer depuis la réponse", exact: true }), info)
  })
}
