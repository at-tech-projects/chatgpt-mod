import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Exploration · Exploration · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    const reopen = page.getByText("Explorer le projet avec un agent", { exact: true })
    await reopen.click()
    await capture(
      page.getByRole("group").filter({
        has: page.getByRole("textbox", { name: "Question sur le projet", exact: true }),
      }),
      info,
      { reopen },
    )
  })
}
