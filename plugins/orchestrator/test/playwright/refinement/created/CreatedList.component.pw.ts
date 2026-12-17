import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("CreatedList · Tickets créés · " + theme, async ({ page }, info) => {
    await mount(page, "refinement-created", theme)

    await capture(
      page.getByRole("region", { name: "Tickets créés", exact: true }).getByRole("list"),
      info,
    )
  })
}
