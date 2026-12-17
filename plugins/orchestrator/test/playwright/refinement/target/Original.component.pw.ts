import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Original · Besoin lié · " + theme, async ({ page }, info) => {
    await mount(page, "target", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await page.getByRole("button", { name: "Partir d’un ticket", exact: true }).click()
    await page.getByRole("button", { name: "#1 Synchroniser un document", exact: true }).click()
    const open = page.getByText("Relire le ticket initial", { exact: true })
    await open.click()
    await capture(page.getByText("Relire le ticket initial", { exact: true }), info, {
      reopen: open,
    })
  })
}
