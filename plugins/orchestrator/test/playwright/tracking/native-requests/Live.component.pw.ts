import { expect, test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Live · Demandes natives · " + theme, async ({ page }, info) => {
    await mount(page, "native", theme)

    const target = page.getByRole("region", { name: "Demandes de Codex", exact: true })
    await expect(
      target.getByRole("heading", { name: "Saisie et autorisation requises", exact: true }),
    ).toBeVisible()
    await capture(target, info)
  })
}
