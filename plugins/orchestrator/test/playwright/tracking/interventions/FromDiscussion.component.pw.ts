import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("FromDiscussion · Proposition · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-proposal", theme)

    await capture(page.getByRole("button", { name: "Affiner un besoin", exact: true }), info)
  })
}
