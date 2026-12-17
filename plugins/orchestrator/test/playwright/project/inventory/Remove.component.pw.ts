import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Remove · Retrait de copie · " + theme, async ({ page }, info) => {
    await mount(page, "removal", theme)
    await page.getByRole("radio", { name: "Copies de travail", exact: true }).click()
    await page.getByRole("button", { name: "Examiner le retrait", exact: true }).click()
    await capture(page.getByRole("dialog", { name: "Retirer cette copie ?", exact: true }), info)
  })
}
