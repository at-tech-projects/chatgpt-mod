import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Parent · Découpage depuis le pilotage · " + theme, async ({ page }, info) => {
    const scene = await mount(page, "tracking-proposal", theme)
    await scene.act("steering")
    await page.getByRole("button", { name: "Déplier le pilotage", exact: true }).click()
    await capture(page.getByRole("region", { name: "Pilotage des tickets", exact: true }), info)
  })
}
