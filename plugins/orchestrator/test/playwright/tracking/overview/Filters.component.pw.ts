import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Filters · Vue d’ensemble · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-list", theme)

    await capture(page.getByRole("group", { name: "Filtrer les tickets", exact: true }), info)
  })
}
