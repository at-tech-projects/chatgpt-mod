import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("CompactionAction · Compactage · " + theme, async ({ page }, info) => {
    await mount(page, "compaction", theme)

    await capture(page.getByRole("button", { name: "Compacter le contexte", exact: true }), info)
  })
}
