import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Actions · Source et concurrence · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)

    await capture(page.getByRole("button", { name: "Enregistrer", exact: true }), info)
  })
}
