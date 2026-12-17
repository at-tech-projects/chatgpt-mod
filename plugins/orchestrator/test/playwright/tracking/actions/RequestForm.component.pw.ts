import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("RequestForm · Arrêt · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-agent", theme)
    await page.getByRole("button", { name: "Arrêter", exact: true }).click()
    await capture(page.getByRole("dialog", { name: "Arrêter", exact: true }), info)
  })
}
