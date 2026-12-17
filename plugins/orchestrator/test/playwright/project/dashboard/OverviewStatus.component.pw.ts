import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("OverviewStatus · Erreur du projet · " + theme, async ({ page }, info) => {
    await mount(page, "projectError", theme)

    await capture(
      page.getByRole("alert").filter({ hasText: "Chargement du projet impossible." }),
      info,
    )
  })
}
