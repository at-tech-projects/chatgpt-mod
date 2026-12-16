import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Steps · Vue d’ensemble · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-list", theme)

    await capture(page.getByText("Spécification", { exact: true }), info)
  })
}
