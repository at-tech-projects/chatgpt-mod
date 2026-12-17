import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Abandon · Abandon des liens · " + theme, async ({ page }, info) => {
    await mount(page, "recovery", theme)
    await page
      .getByRole("button", { name: "Abandonner la sauvegarde locale…", exact: true })
      .click()
    await capture(
      page.getByRole("dialog", { name: "Abandonner les liens en attente ?", exact: true }),
      info,
    )
  })
}
