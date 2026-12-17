import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ApprovalSelection · Approbation individuelle · " + theme, async ({ page }, info) => {
    await mount(page, "ready", theme)

    await capture(
      page.getByRole("combobox", { name: "Approbation de ce ticket", exact: true }),
      info,
    )
  })
}
