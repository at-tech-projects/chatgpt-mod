import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ScopeChange · Changement de périmètre · " + theme, async ({ page }, info) => {
    await mount(page, "scope", theme)

    await capture(
      page.getByRole("button", { name: "Conserver le périmètre actuel", exact: true }),
      info,
    )
  })
}
