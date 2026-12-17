import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("Target · Besoin lié · " + theme, async ({ page }, info) => {
    await mount(page, "target", theme)
    await page.getByRole("button", { name: "Affiner un besoin", exact: true }).click()
    await page.getByRole("button", { name: "Partir d’un ticket", exact: true }).click()
    await page.getByRole("button", { name: "#1 Synchroniser un document", exact: true }).click()
    const reopen = page.getByText("Relire le ticket initial", { exact: true })
    await reopen.click()
    await capture(
      page.getByRole("group").filter({
        has: page
          .getByText("Synchroniser les modifications hors ligne.", { exact: true })
          .filter({ visible: true }),
      }),
      info,
      {
        reopen,
        also: [
          page.getByText("Ticket de départ · Synchroniser un document"),
          page.getByRole("button", { name: "Détacher", exact: true }),
        ],
      },
    )
  })
}
