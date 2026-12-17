import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("CardLinks · Tableau · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)

    await capture(page.getByText("1 sous-ticket", { exact: true }), info)
  })
}
