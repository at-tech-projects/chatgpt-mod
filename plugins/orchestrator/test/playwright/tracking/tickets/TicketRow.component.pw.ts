import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TicketRow · Inspecteur · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)

    await capture(
      page.getByRole("button", { name: "#142 Brouillons hors ligne Tests en cours", exact: true }),
      info,
    )
  })
}
