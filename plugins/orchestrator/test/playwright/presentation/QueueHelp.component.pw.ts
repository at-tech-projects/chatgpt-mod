import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("QueueHelp · File d’attente · " + theme, async ({ page }, info) => {
    await mount(page, "queue", theme)
    const open = page.getByText("Pourquoi cette attente ?", { exact: true })
    await open.click()
    await capture(page.getByText("Pourquoi cette attente ?", { exact: true }), info, {
      reopen: open,
    })
  })
}
