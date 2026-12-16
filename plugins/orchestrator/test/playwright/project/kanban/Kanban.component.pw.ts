import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Kanban · Tableau · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)

    await capture(page.getByRole("region", { name: "À faire", exact: true }), info)
  })
}
