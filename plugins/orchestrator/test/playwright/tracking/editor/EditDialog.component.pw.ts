import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("EditDialog · Éditeur et fichiers · " + theme, async ({ page }, info) => {
    await mount(page, "editor", theme)
    const open = page.getByRole("button", { name: "Modifier le ticket", exact: true })
    await open.click()
    await capture(page.getByRole("dialog", { name: "Modifier #142", exact: true }), info, {
      reopen: open,
    })
  })
}
