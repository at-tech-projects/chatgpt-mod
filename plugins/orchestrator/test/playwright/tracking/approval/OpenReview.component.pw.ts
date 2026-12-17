import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("OpenReview · Spécification à relire · " + theme, async ({ page }, info) => {
    await mount(page, "approval", theme)

    await capture(page.getByRole("button", { name: "Relire la spécification", exact: true }), info)
  })
}
