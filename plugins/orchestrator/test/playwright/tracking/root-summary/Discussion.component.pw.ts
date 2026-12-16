import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Discussion · Découpage depuis le pilotage · " + theme, async ({ page }, info) => {
    const scene = await mount(page, "tracking-proposal", theme)
    await scene.act("steering")
    await page.getByRole("button", { name: "Déplier le pilotage", exact: true }).click()
    await capture(page.getByRole("button", { name: "Replier le pilotage", exact: true }), info)
  })
}
