import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Compose · Discussion avec l’agent · " + theme, async ({ page }, info) => {
    await mount(page, "exchange", theme)

    await capture(page.getByRole("textbox", { name: "Message à l’agent", exact: true }), info)
  })
}
