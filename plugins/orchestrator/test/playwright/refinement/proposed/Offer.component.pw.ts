import { expect, test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Offer · Proposition · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)

    const target = page.getByRole("region", { name: "Découpage proposé", exact: true })
    await expect(
      target.getByRole("button", { name: "Examiner le découpage", exact: true }),
    ).toBeVisible()
    await capture(target, info)
  })
}
