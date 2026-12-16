import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Live · Demandes natives · " + theme, async ({ page }, info) => {
    await mount(page, "native", theme)

    await capture(
      page.getByRole("heading", { name: "Saisie et autorisation requises", exact: true }),
      info,
    )
  })
}
