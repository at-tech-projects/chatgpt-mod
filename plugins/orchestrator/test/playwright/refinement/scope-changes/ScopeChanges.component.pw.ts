import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("ScopeChanges · Changement de périmètre · " + theme, async ({ page }, info) => {
    await mount(page, "scope", theme)

    await capture(page.getByRole("button", { name: /^Revoir le périmètre/u }), info)
  })
}
