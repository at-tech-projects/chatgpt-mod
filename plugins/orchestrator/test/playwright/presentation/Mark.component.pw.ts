import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("Mark · Inspecteur · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-inspector", theme)

    await capture(
      page.getByRole("button", { name: "#145 Export Markdown Bloqué", exact: true }),
      info,
    )
  })
}
