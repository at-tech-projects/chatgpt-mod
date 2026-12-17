import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Exchange · Discussion avec l’agent · " + theme, async ({ page }, info) => {
    await mount(page, "exchange", theme)

    await capture(
      page.getByText("Une version plus récente peut déjà exister.", { exact: true }),
      info,
    )
  })
}
