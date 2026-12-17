import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("LoadMore · Tickets prêts · " + theme, async ({ page }, info) => {
    await mount(page, "ready", theme)

    await capture(page.getByRole("button", { name: "Charger plus de tickets", exact: true }), info)
  })
}
