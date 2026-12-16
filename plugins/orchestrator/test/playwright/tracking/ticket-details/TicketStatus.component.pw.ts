import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TicketStatus · Inspecteur · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)

    await capture(page.getByText("En cours", { exact: true }), info)
  })
}
