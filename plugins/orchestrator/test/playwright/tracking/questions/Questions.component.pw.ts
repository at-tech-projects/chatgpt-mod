import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Questions · Questions · " + theme, async ({ page }, info) => {
    await mount(page, "question", theme)

    await capture(page.getByRole("region", { name: "Questions des agents", exact: true }), info)
  })
}
