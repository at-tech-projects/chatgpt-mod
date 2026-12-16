import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("RolePicker · Rôle de la relation · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    await page.getByRole("button", { name: "Modifier le ticket", exact: true }).click()
    await page.getByLabel("Rechercher un ticket à lier").fill("Export")
    await page.getByRole("button", { name: "#145 Export Markdown", exact: true }).click()
    await capture(page.getByRole("button", { name: /^Pr\u00E9requis \u00C0 terminer/u }), info)
  })
}
