import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("QueueHelp · File d’attente · " + theme, async ({ page }, info) => {
    await mount(page, "queue", theme)
    await page.getByText("Pourquoi cette attente ?", { exact: true }).click()
    await capture(page.getByText("Pourquoi cette attente ?", { exact: true }), info)
  })
}
