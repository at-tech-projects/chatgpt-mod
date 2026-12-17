import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Stepper · Source et concurrence · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)

    // The settings row and its nested stepper share the same accessible name.
    const group = page.getByRole("group", { name: "Tâches simultanées", exact: true })
    await capture(group.filter({ hasNot: group }), info)
  })
}
