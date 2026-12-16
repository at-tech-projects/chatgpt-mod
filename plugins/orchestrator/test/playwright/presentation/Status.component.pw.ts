import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("Status · Session bloquée · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-blocked", theme)

    await capture(
      page.getByRole("button", { name: "Session protégée distincte", exact: true }),
      info,
    )
  })
}
