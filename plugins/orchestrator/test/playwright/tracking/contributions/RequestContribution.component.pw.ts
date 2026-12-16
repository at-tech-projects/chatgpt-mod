import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("RequestContribution · Nouvelle contribution · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-contributions", theme)
    await page
      .getByRole("region", { name: "Inspecteur", exact: true })
      .getByRole("button", { name: "Redemander une contribution · Périmètre", exact: true })
      .click()
    await capture(
      page.getByRole("dialog", { name: "Redemander une contribution", exact: true }),
      info,
    )
  })
}
