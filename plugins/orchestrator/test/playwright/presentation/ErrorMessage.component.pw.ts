import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("ErrorMessage · Erreur de source · " + theme, async ({ page }, info) => {
    await mount(page, "error", theme)

    await capture(
      page
        .getByRole("alert")
        .filter({ hasText: "Source des tickets indisponible. Réessayez dans quelques instants." }),
      info,
    )
  })
}
