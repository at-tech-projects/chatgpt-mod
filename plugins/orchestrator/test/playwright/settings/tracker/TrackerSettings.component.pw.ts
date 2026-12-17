import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("TrackerSettings · Source et concurrence · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-settings", theme)

    await capture(page.getByRole("region", { name: "Tickets", exact: true }), info, {
      also: [
        page.getByRole("region", { name: "Agents", exact: true }),
        page.getByRole("region", { name: "Décisions et contexte", exact: true }),
        page.getByRole("button", { name: "Annuler", exact: true }),
        page.getByRole("button", { name: "Enregistrer", exact: true }),
      ],
    })
  })
}
