import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Activity · Journal de mission · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-agent", theme)

    await capture(
      page.getByText("Je vérifie la récupération du brouillon après reconnexion.", { exact: true }),
      info,
    )
  })
}
