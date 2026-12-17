import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("TrackingButton · Ouvrir le suivi · " + theme, async ({ page }, info) => {
    await mount(page, "closedHeader", theme)

    await capture(page.getByRole("button", { name: "Orchestrator", exact: true }), info)
  })
}
