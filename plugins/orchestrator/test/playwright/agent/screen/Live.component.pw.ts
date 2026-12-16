import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Live · Agent actif · " + theme, async ({ page }, info) => {
    await mount(page, "agent", theme)

    await capture(
      page.getByRole("heading", { name: "Synchroniser un document", exact: true }),
      info,
    )
  })
}
