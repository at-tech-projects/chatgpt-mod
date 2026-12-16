import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Results · Recherche de relations · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    await page.getByRole("button", { name: "Modifier le ticket", exact: true }).click()
    await page.getByLabel("Rechercher un ticket à lier").fill("Export")
    await capture(page.getByRole("button", { name: "#145 Export Markdown", exact: true }), info)
  })
}
