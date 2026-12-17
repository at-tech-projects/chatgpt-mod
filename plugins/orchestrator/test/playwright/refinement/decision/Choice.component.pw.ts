import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Choice · Question ouverte · " + theme, async ({ page }, info) => {
    await mount(page, "decision", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await capture(
      page.getByRole("textbox", { name: "Décision pour cette question", exact: true }),
      info,
    )
  })
}
