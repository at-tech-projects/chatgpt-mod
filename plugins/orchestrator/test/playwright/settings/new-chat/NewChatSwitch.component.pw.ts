import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("NewChatSwitch · Nouvelle discussion · " + theme, async ({ page }, info) => {
    await mount(page, "setup", theme)

    await capture(page.getByRole("switch", { name: "Orchestrator", exact: true }), info)
  })
}
