import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Explanation · Exploration · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await page.getByText("Explorer le projet avec un agent", { exact: true }).click()
    await capture(page.getByText(/^La question ci-dessous/u), info)
  })
}
