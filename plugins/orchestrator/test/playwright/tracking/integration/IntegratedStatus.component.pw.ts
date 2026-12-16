import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("IntegratedStatus · Révision intégrée · " + theme, async ({ page }, info) => {
    await mount(page, "integrated", theme)

    await capture(page.getByText("Intégré dans main · a34c3fa", { exact: true }), info)
  })
}
