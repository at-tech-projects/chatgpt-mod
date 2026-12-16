import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Mission · Contributions et preuves · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-contributions", theme)

    await capture(
      page
        .getByRole("region", { name: "Inspecteur", exact: true })
        .getByRole("button", { name: "Preuve v2 · Périmètre", exact: true }),
      info,
    )
  })
}
