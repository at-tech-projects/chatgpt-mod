import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("PromptForm · Précision · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-agent", theme)
    await page.getByRole("button", { name: "Préciser à l’agent", exact: true }).click()
    await capture(page.getByRole("textbox", { name: "Précision", exact: true }), info)
  })
  test("PromptForm · Correction · " + theme, async ({ page }, info) => {
    await mount(page, "approval", theme)
    await page.getByRole("button", { name: "Demander une correction", exact: true }).click()
    await capture(page.getByRole("textbox", { name: "Correction demandée", exact: true }), info)
  })
}
