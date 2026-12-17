import { test } from "@playwright/test"

import { capture, mount, themes } from "../render.ts"

for (const theme of themes) {
  test("QueueHelp · File d’attente · " + theme, async ({ page }, info) => {
    await mount(page, "queue", theme)
    const reopen = page.getByText("Pourquoi cette attente ?", { exact: true })
    await reopen.click()
    await capture(
      page.getByRole("group").filter({
        has: page
          .getByText("L’étape suivante nécessite une place libre.")
          .filter({ visible: true }),
      }),
      info,
      { reopen },
    )
  })
}
