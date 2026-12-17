import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Choose · Choisir un ticket existant · " + theme, async ({ page }, info) => {
    await mount(page, "ready", theme)
    await page.getByRole("button", { name: "Ajouter", exact: true }).click()
    await page.getByRole("menuitem", { name: "Choisir un ticket existant", exact: true }).click()
    await capture(
      page.getByRole("dialog", { name: "Choisir un ticket existant", exact: true }),
      info,
    )
  })
  test("Choose · Choix du ticket · " + theme, async ({ page }, info) => {
    await mount(page, "root", theme)
    await page.getByRole("button", { name: "Déplier le pilotage", exact: true }).click()
    await page.getByRole("button", { name: "Choisir un ticket", exact: true }).click()
    await capture(page.getByRole("dialog", { name: "Choisir un ticket", exact: true }), info)
  })
}
