import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Digest · Résumé · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-digest", theme)

    await capture(page.getByRole("region", { name: "Pilotage des tickets", exact: true }), info)
  })
}
