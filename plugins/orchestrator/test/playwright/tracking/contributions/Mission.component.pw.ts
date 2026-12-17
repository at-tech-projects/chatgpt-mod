import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Mission · Contributions et preuves · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-contributions", theme)

    await capture(
      page.getByRole("listitem").filter({
        hasNot: page.getByRole("list", { name: "Spécialistes", exact: true }),
        has: page.getByText("Conserver le brouillon", { exact: true }).filter({ visible: true }),
      }),
      info,
      { reopen: page.getByRole("button", { name: "Preuve v2 · Périmètre", exact: true }) },
    )
  })
}
