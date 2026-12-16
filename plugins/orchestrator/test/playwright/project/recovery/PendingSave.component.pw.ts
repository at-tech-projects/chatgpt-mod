import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("PendingSave · Sauvegarde en attente · " + theme, async ({ page }, info) => {
    await mount(page, "recovery", theme)

    await capture(
      page.getByRole("button", { name: "Abandonner la sauvegarde locale…", exact: true }),
      info,
    )
  })
}
