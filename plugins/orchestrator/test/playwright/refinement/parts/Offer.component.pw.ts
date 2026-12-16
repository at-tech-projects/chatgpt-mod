import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Offer · Question ouverte · " + theme, async ({ page }, info) => {
    await mount(page, "decision", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await capture(page.getByRole("button", { name: "Découper en tickets", exact: true }), info)
  })
}
