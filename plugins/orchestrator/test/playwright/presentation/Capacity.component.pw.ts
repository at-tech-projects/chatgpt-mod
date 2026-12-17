import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("Capacity · Contrôle local · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-guard", theme)

    await capture(
      page.getByRole("radiogroup", { name: "Capacité de la nouvelle session", exact: true }),
      info,
    )
  })
}
