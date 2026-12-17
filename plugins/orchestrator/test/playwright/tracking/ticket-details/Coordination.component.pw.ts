import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Coordination · Modèle de la session · " + theme, async ({ page }, info) => {
    await mount(page, "coordination", theme)
    await page.getByRole("button", { name: "Détails techniques", exact: true }).click()
    await capture(page.getByText(/La coordination utilise Atlas/u), info)
  })
}
