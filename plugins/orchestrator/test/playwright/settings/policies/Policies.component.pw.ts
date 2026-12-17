import { expect, test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Policies · Projet et politiques · " + theme, async ({ page }, info) => {
    await mount(page, "settings", theme)

    const target = page.getByRole("region", { name: "Décisions et contexte", exact: true })
    await expect(
      target.getByRole("combobox", { name: "Approbation des spécifications", exact: true }),
    ).toBeVisible()
    await capture(target, info)
  })
}
