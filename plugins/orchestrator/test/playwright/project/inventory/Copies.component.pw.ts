import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Copies · Copie active · " + theme, async ({ page }, info) => {
    await mount(page, "copies", theme)
    await page.getByRole("radio", { name: "Copies de travail", exact: true }).click()
    await capture(page.getByText("Un agent utilise cette copie.", { exact: true }), info)
  })
}
