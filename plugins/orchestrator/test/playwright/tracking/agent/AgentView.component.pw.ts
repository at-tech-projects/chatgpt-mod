import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("AgentView · Journal de mission · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-agent", theme)

    await capture(page.getByRole("region", { name: "Détail de l’agent", exact: true }), info)
  })
}
