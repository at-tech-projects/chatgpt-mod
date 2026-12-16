import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Drawer · Fiche et liens · " + theme, async ({ page }, info) => {
    await mount(page, "project", theme)
    await page.getByRole("button", { name: /^#142 /u }).click()
    await capture(page.getByRole("dialog", { name: "Fiche du ticket", exact: true }), info)
  })
}
