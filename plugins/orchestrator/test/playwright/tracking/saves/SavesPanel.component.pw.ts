import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("SavesPanel · Échec du développement · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-failed", theme)

    await capture(page.getByRole("region", { name: "Modifications conservées", exact: true }), info)
  })
  test("SavesPanel · Modifications conservées · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-failed", theme)
    const open = page.getByRole("button", { name: "Voir les modifications", exact: true })
    await open.click()
    await capture(
      page.getByRole("dialog", { name: "Modifications conservées", exact: true }),
      info,
      { reopen: open },
    )
  })
}
