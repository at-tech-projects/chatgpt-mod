import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Tools · Tableau · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)

    await capture(
      page.getByRole("radiogroup", { name: "Affichage des tickets", exact: true }),
      info,
    )
  })
}
