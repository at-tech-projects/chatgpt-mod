import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TicketSaves · Échec du développement · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-failed", theme)

    await capture(page.getByRole("region", { name: "Modifications conservées", exact: true }), info)
  })
}
