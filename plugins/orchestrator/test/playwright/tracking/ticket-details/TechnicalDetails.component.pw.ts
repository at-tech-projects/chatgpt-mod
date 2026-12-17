import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TechnicalDetails · Détails techniques · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)
    const reopen = page.getByRole("button", { name: "Détails techniques", exact: true })
    await reopen.click()
    await capture(page.getByRole("dialog", { name: "Détails techniques", exact: true }), info, {
      reopen,
    })
  })
}
