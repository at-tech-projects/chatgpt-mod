import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Finding · Constat de l’exploration · " + theme, async ({ page }, info) => {
    await mount(page, "finding", theme)
    await page.getByText("Explorer le projet avec un agent", { exact: true }).click()
    await capture(
      page.getByRole("button", { name: "Insérer le constat dans la fiche", exact: true }),
      info,
    )
  })
}
