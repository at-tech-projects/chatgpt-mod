import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Feed · Journal de mission · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-agent", theme)

    await capture(page.getByText("bun test", { exact: true }), info)
  })
}
