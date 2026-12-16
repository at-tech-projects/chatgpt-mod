import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ColumnNames · Vue d’ensemble · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-list", theme)

    await capture(page.getByText("Dernière activité", { exact: true }), info)
  })
}
