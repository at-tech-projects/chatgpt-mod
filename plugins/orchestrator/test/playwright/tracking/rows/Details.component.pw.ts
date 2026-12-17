import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Details · Vue d’ensemble · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-list", theme)

    await capture(page.getByRole("button", { name: "Ouvrir l’inspecteur", exact: true }), info)
  })
}
