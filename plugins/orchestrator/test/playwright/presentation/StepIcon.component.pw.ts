import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("StepIcon · Inspecteur · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)

    await capture(page.getByRole("img", { name: "En attente", exact: true }), info)
  })
}
