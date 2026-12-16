import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Review · Conversion dans l’éditeur · " + theme, async ({ page }, info) => {
    await mount(page, "decision", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await page.getByRole("button", { name: "Relire dans l’éditeur", exact: true }).click()
    await capture(page.getByRole("textbox", { name: "Titre", exact: true }), info)
  })
}
