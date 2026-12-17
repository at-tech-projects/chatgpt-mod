import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("AgentTitle · Journal de mission · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-agent", theme)

    await capture(page.getByRole("heading", { name: "Brouillons hors ligne", exact: true }), info)
  })
}
