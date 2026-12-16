import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Back · Fiche liée · " + theme, async ({ page }, info) => {
    await mount(page, "root", theme)
    await page.getByRole("button", { name: "Déplier le pilotage", exact: true }).click()
    await page.getByRole("button", { name: "Voir la fiche", exact: true }).click()
    await page.getByRole("button", { name: "#143 Recherche dans les projets", exact: true }).click()
    await capture(page.getByRole("button", { name: "Retour au ticket", exact: true }), info)
  })
}
