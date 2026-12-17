import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Back · Navigation entre tickets · " + theme, async ({ page }, info) => {
    await mount(page, "project", theme)
    await page.getByRole("button", { name: /^#142 /u }).click()
    await page.getByRole("button", { name: "#143 Recherche dans les projets", exact: true }).click()
    await capture(page.getByRole("button", { name: "Retour au ticket", exact: true }), info)
  })
}
