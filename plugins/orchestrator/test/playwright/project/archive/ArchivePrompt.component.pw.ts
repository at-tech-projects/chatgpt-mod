import { expect, test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ArchivePrompt · Archivage · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    await page.getByRole("button", { name: "Retirer du suivi", exact: true }).click()
    const target = page.getByRole("dialog", { name: "Retirer du suivi ?", exact: true })
    await expect(target.getByRole("button", { name: "Retirer", exact: true })).toBeVisible()
    await capture(target, info)
  })
}
