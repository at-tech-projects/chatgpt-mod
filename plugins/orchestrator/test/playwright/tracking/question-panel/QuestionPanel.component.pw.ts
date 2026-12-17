import { test } from "@playwright/test"

import { capture, mount, themes } from "../../render.ts"

for (const theme of themes) {
  test("QuestionPanel · Questions · " + theme, async ({ page }, info) => {
    await mount(page, "question", theme)

    await capture(page.getByRole("textbox", { name: "Réponse", exact: true }), info)
  })
}
