import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Actions · Demandes natives · " + theme, async ({ page }, info) => {
    await mount(page, "native", theme)

    await capture(page.getByRole("button", { name: "Ouvrir dans Codex", exact: true }), info)
  })
}
