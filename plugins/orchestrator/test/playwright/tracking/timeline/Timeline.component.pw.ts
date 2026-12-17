import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Timeline · Inspecteur · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)

    await capture(page.getByRole("list", { name: "Étapes", exact: true }), info)
  })
}
