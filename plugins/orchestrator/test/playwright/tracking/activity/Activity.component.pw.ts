import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Activity · Brouillon de synthèse · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)
    await page.getByRole("tab", { name: "Activité", exact: true }).click()
    const open = page.getByRole("button", { name: "Aperçu du brouillon", exact: true })
    await open.click()
    await capture(page.getByText("6 tickets suivis", { exact: true }), info, {
      also: [page.getByRole("tabpanel", { name: "Activité", exact: true })],
      reopen: open,
    })
  })
}
