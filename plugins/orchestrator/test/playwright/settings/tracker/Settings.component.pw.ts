import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Settings · Source et concurrence · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)

    await capture(page.getByRole("region", { name: "Décisions et contexte", exact: true }), info)
  })
}
