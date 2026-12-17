import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("SaveItem · Échec du développement · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-failed", theme)

    await capture(
      page
        .getByRole("listitem")
        .filter({ has: page.getByRole("button", { name: "Voir les modifications", exact: true }) }),
      info,
    )
  })
}
