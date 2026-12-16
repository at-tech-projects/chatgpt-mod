import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Comparison · Comparer les brouillons · " + theme, async ({ page }, info) => {
    await mount(page, "comparison", theme)
    await page.getByRole("button", { name: "Modifier le ticket", exact: true }).click()
    await page
      .getByText("La version du ticket a changé. Comparer les descriptions", { exact: true })
      .click()
    await capture(page.getByText("Ticket actuel", { exact: true }), info)
  })
}
