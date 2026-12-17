import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("CompactRows · Liste compacte · " + theme, async ({ page }, info) => {
    await mount(page, "compact", theme)

    await capture(page.getByRole("button", { name: /^#142 /u }), info)
  })
}
