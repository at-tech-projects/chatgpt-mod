import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Toggle · Résumé · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-digest", theme)

    await capture(page.getByRole("button", { name: "Déplier le pilotage", exact: true }), info)
  })
}
