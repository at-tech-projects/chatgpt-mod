import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("OpenAgent · Questions · " + theme, async ({ page }, info) => {
    await mount(page, "question", theme)

    await capture(page.getByRole("button", { name: "Je veux en discuter", exact: true }), info)
  })
}
