import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Creation · Tableau · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)

    await capture(page.getByRole("button", { name: "Nouveau ticket", exact: true }), info)
  })
}
