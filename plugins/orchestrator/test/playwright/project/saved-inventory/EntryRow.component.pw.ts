import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("EntryRow · Sauvegardes du projet · " + theme, async ({ page }, info) => {
    await mount(page, "saved", theme)
    await page.getByRole("radio", { name: "Copies de travail", exact: true }).click()
    await capture(page.getByRole("button", { name: "Supprimer", exact: true }), info)
  })
}
