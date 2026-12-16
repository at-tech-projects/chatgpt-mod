import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Card · Tableau · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)

    await capture(
      page.getByRole("button", { name: "#145 Export Markdown Bloqué", exact: true }),
      info,
    )
  })
}
