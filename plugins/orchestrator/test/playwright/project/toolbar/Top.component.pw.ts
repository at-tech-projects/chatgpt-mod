import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Top · Tableau · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)

    await capture(page.getByRole("button", { name: "Voir les archives", exact: true }), info)
  })
}
