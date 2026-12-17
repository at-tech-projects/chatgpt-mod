import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("AgentScreen · Agent actif · " + theme, async ({ page }, info) => {
    await mount(page, "agent", theme)

    await capture(page.getByRole("region", { name: "Détail de l’agent", exact: true }), info)
  })
}
