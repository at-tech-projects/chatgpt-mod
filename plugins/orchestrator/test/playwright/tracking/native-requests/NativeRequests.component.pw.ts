import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("NativeRequests · Demandes natives · " + theme, async ({ page }, info) => {
    await mount(page, "native", theme)

    await capture(page.getByRole("region", { name: "Demandes de Codex", exact: true }), info)
  })
}
