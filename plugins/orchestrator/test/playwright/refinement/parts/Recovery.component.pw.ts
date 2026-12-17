import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Recovery · Création à vérifier · " + theme, async ({ page }, info) => {
    await mount(page, "pending", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await capture(page.getByText("Création à vérifier dans la source", { exact: true }), info)
  })
}
