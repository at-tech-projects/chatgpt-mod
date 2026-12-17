import { expect, test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("CoordinationModel · Projet et politiques · " + theme, async ({ page }, info) => {
    await mount(page, "settings", theme)

    const target = page.getByRole("group", { name: "Modèle de coordination", exact: true })
    await expect(
      target.getByRole("combobox", { name: "Modèle de coordination", exact: true }),
    ).toBeVisible()
    await capture(target, info)
  })
}
