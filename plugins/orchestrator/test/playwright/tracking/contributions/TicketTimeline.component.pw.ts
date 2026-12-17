import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TicketTimeline · Contributions et preuves · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-contributions", theme)

    await capture(
      page
        .getByRole("region", { name: "Inspecteur" })
        .getByRole("list", { name: "Étapes", exact: true }),
      info,
    )
  })
}
