import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Preferences · Projet et politiques · " + theme, async ({ page }, info) => {
    await mount(page, "settings", theme)

    await capture(page.getByRole("combobox", { name: "Projet", exact: true }), info)
  })
}
