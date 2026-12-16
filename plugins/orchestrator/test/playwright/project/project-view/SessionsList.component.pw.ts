import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("SessionsList · Sessions · " + theme, async ({ page }, info) => {
    await mount(page, "navigation", theme)
    await page.getByRole("radio", { name: "Sessions", exact: true }).click()
    await capture(page.getByRole("heading", { name: "Sessions du projet", exact: true }), info)
  })
}
