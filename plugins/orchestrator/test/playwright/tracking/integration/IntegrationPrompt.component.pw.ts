import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("IntegrationPrompt · Intégration · " + theme, async ({ page }, info) => {
    await mount(page, "integration", theme)
    await page.getByRole("button", { name: "Intégrer", exact: true }).click()
    await capture(page.getByRole("button", { name: "Confirmer l’intégration", exact: true }), info)
  })
}
