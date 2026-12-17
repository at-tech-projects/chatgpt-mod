import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("Markdown · Contributions et preuves · " + theme, async ({ page }, info) => {
    await mount(page, "tracking-contributions", theme)

    await capture(
      page
        .getByRole("region", { name: "Inspecteur" })
        .getByText("Conserver le brouillon", { exact: true }),
      info,
    )
  })
}
