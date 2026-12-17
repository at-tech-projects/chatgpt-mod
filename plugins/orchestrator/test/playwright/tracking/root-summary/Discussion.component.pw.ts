import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Discussion · Découpage depuis le pilotage · " + theme, async ({ page }, info) => {
    const scene = await mount(page, "tracking-proposal", theme)
    await scene.act("steering")
    const reopen = page.getByRole("button", { name: "Déplier le pilotage", exact: true })
    await reopen.click()
    const expanded = page
      .getByRole("region", { name: "Pilotage des tickets", exact: true })
      .filter({
        has: page.getByRole("button", { name: "Replier le pilotage", exact: true }),
      })
    await capture(expanded, info, { reopen })
  })
}
