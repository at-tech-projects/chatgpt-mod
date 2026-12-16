import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TicketFields · Nouveau ticket · " + theme, async ({ page }, info) => {
    await mount(page, "ready", theme)
    await page.getByRole("button", { name: "Ajouter", exact: true }).click()
    await page.getByRole("menuitem", { name: "Nouveau ticket", exact: true }).click()
    await capture(page.getByRole("textbox", { name: "Titre", exact: true }), info)
  })
}
