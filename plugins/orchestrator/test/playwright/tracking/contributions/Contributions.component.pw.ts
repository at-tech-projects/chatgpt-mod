import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Contributions · Contributions et preuves · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-contributions", theme)

    await capture(
      page
        .getByRole("region", { name: "Inspecteur" })
        .getByRole("list", { name: "Spécialistes", exact: true }),
      info,
    )
  })
}
