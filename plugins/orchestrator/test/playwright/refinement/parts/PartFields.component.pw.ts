import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("PartFields · Découpage et prérequis · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)
    await page.getByRole("button", { name: "Examiner le découpage", exact: true }).click()
    await capture(page.getByRole("textbox", { name: "Titre 1", exact: true }), info)
  })
}
