import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Source · Dépôt GitHub · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)
    await page.getByRole("combobox", { name: "Source des tickets", exact: true }).click()
    await page.getByRole("option", { name: /^GitHub Issues/u }).click()
    await capture(page.getByRole("textbox", { name: "Dépôt GitHub", exact: true }), info)
  })
}
