import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ProposedSplit · Proposition · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)

    await capture(page.getByRole("region", { name: "Découpage proposé", exact: true }), info)
  })
}
