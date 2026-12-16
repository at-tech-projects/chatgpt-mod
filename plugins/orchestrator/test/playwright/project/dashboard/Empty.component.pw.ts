import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Empty · Projet vide · " + theme, async ({ page }, info) => {
    await mount(page, "empty", theme)

    await capture(page.getByText("Aucun ticket à afficher.", { exact: true }), info)
  })
}
