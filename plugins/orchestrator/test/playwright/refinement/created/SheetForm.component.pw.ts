import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("SheetForm · Tickets créés · " + theme, async ({ page }, info) => {
    await mount(page, "refinement-created", theme)

    await capture(page.getByText("4 tickets créés", { exact: true }), info)
  })
}
