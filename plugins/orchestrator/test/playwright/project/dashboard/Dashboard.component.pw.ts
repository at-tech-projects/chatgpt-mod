import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Dashboard · Tableau · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)

    await capture(page.getByRole("region", { name: "Tickets du projet", exact: true }), info)
  })
}
