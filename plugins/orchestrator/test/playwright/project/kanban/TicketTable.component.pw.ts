import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TicketTable · Liste · " + theme, async ({ page }, info) => {
    await mount(page, "project-board", theme)
    await page.getByRole("radio", { name: "Liste", exact: true }).click()
    await capture(page.getByText("Dernière activité", { exact: true }), info)
  })
}
