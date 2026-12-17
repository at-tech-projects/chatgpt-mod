import { expect, test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Live · Agent actif · " + theme, async ({ page }, info) => {
    await mount(page, "agent", theme)

    const target = page.getByRole("region", { name: "Détail de l’agent", exact: true })
    await expect(
      target.getByRole("heading", { name: "Synchroniser un document", exact: true }),
    ).toBeVisible()
    await capture(target, info)
  })
}
