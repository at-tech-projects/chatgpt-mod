import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Launch · Tickets créés · " + theme, async ({ page }, info) => {
    await mount(page, "refinement-created", theme)

    await capture(
      page.getByRole("button", { name: "Lancer les tickets prêts (1)", exact: true }),
      info,
    )
  })
}
