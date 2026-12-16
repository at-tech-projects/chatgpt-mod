import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Context · Pilotage déplié · " + theme, async ({ page }, info) => {
    await mount(page, "root", theme)
    await page.getByRole("button", { name: "Déplier le pilotage", exact: true }).click()
    await capture(page.getByText("Bloqué par Raccourcis clavier", { exact: true }), info)
  })
}
