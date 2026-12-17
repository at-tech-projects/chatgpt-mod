import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("RequestContribution · Nouvelle contribution · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-contributions", theme)
    const trigger = { name: "Redemander une contribution · Périmètre", exact: true }
    await page
      .getByRole("region", { name: "Inspecteur", exact: true })
      .getByRole("button", trigger)
      .click()
    await capture(
      page.getByRole("dialog", { name: "Redemander une contribution", exact: true }),
      info,
      { reopen: page.getByRole("button", trigger) },
    )
  })
}
