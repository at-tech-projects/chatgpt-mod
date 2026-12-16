import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Notes · Reprise · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-failed", theme)
    await page.getByRole("button", { name: "Reprendre", exact: true }).click()
    await capture(page.getByRole("dialog").getByText(/^La tentative 1/u), info)
  })
}
