import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Offer · Proposition · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)

    await capture(page.getByRole("button", { name: "Examiner le découpage", exact: true }), info)
  })
}
