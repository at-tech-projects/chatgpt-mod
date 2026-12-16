import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("CoordinationModel · Projet et politiques · " + theme, async ({ page }, info) => {
    await mount(page, "settings", theme)

    await capture(page.getByRole("combobox", { name: "Modèle de coordination", exact: true }), info)
  })
}
