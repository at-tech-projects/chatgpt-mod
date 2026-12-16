import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TrackerSettings · Source et concurrence · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)

    await capture(page.getByRole("combobox", { name: "Source des tickets", exact: true }), info)
  })
}
