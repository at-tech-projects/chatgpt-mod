import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Indicator · Indicateur de question · " + theme, async ({ page }, info) => {
    await mount(page, "pendingQuestion", theme)

    await capture(page.getByText("1 question", { exact: true }), info)
  })
}
