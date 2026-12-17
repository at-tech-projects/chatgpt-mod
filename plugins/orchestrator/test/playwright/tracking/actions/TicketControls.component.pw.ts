import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TicketControls · Inspecteur · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)

    await capture(
      page.getByRole("group", { name: "Actions pour #142 Brouillons hors ligne", exact: true }),
      info,
    )
  })
}
