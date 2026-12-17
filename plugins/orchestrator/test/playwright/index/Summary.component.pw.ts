import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("Summary · Question en attente · " + theme, async ({ page }, info) => {
    await mount(page, "summary", theme)

    await capture(page.getByRole("button", { name: "1 question", exact: true }), info)
  })
}
