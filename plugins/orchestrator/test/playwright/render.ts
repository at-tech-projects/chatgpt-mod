import { openScene, reviewComponent } from "@chatgpt-mod/playwright"
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test"

import type { preview } from "../visual/preview.tsx"

type State = Parameters<typeof preview>[0]
type Scene = "project-board" | "refinement-created" | `tracking-${string}`
export const themes = ["dark", "light"] as const

export const mount = async (page: Page, name: Scene | State, theme: (typeof themes)[number]) => {
  const direct =
    name.startsWith("tracking-") || name === "project-board" || name === "refinement-created"
  const scene = await openScene(page, "orchestrator/" + (direct ? name : "tracking-inspector"), {
    theme,
  })
  if (!direct) await scene.act("preview", name)
  return scene
}

export const capture = async (target: Locator, info: TestInfo) => {
  const page = target.page()
  await expect(target).toBeVisible()
  await target.scrollIntoViewIfNeeded()
  await page.mouse.move(0, 0)
  await expect(page.getByRole("tooltip")).toHaveCount(0)
  await expect(target).toBeInViewport()
  await info.attach(info.title, {
    body: await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" }),
    contentType: "image/png",
  })
  await reviewComponent(page, info)
}
