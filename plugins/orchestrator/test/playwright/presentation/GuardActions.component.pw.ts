import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("GuardActions · Contrôle local · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-guard", theme)

    await capture(
      page.getByRole("group").filter({
        has: page.getByRole("button", { name: "Créer la session encadrée", exact: true }),
      }),
      info,
      { reopen: page.getByText("Session distincte avec contrôle local", { exact: true }) },
    )
  })
}
