import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("LaunchReady · Tickets prêts · " + theme, async ({ page }, info) => {
    await mount(page, "ready", theme)

    await capture(
      page.getByRole("button", { name: "Lancer les tickets prêts (6)", exact: true }),
      info,
    )
  })
}
