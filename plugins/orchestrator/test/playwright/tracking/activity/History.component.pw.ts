import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("History · Historique · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)
    await page.getByRole("tab", { name: "Activité", exact: true }).click()
    await capture(page.getByText("Revue approuvée", { exact: true }), info)
  })
}
