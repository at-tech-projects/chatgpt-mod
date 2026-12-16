import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("RootSummary · Pilotage de la discussion · " + theme, async ({ page }, info) => {
    const scene = await mount(page, "tracking-proposal", theme)
    await scene.act("steering")
    await capture(page.getByRole("region", { name: "Pilotage des tickets", exact: true }), info)
  })
}
