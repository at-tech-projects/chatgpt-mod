import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Relations · Éditeur et fichiers · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    await page.getByRole("button", { name: "Modifier le ticket", exact: true }).click()
    await capture(
      page.getByRole("searchbox", { name: "Rechercher un ticket à lier", exact: true }),
      info,
    )
  })
}
