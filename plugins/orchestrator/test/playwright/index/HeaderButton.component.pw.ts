import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("HeaderButton · Barre de titre · " + theme, async ({ page }, info) => {
    await mount(page, "header", theme)

    await capture(page.getByRole("button", { name: "Suivi", exact: true }), info)
  })
}
