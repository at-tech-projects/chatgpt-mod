import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Stepper · Source et concurrence · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)

    await capture(
      page.getByRole("button", { name: "Augmenter le nombre de tâches", exact: true }),
      info,
    )
  })
}
