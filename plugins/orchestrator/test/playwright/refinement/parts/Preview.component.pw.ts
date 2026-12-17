import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Preview · Découpage et prérequis · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)
    await page.getByRole("button", { name: "Examiner le découpage", exact: true }).click()
    await capture(
      page
        .getByRole("group")
        .filter({ has: page.getByText("Relire le besoin et les décisions", { exact: true }) }),
      info,
    )
  })
}
