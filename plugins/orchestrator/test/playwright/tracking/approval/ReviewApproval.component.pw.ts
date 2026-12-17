import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ReviewApproval · Relecture · " + theme, async ({ page }, info) => {
    await mount(page, "approval", theme)
    const open = page.getByRole("button", { name: "Relire la spécification", exact: true })
    await open.click()
    await capture(page.getByRole("dialog", { name: /^Sp\u00E9cification \u00B7/u }), info, {
      reopen: open,
    })
  })
}
