import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Framing · Spécialistes · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)
    await page.getByRole("radio", { name: "4 spécialistes", exact: true }).click()
    await capture(
      page.getByRole("radiogroup", { name: "Spécialistes du cadrage", exact: true }),
      info,
    )
  })
}
