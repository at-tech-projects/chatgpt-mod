import { openScene, reviewBounds, componentKey, isolatedCapture } from "@chatgpt-mod/playwright"
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test"

import type { preview } from "../visual/preview.tsx"

type State = Parameters<typeof preview>[0]
type Scene = "project-board" | "refinement-created" | `tracking-${string}`
export const themes = ["dark", "light"] as const

export const mount = async (page: Page, name: Scene | State, theme: (typeof themes)[number]) => {
  const direct =
    name.startsWith("tracking-") || name === "project-board" || name === "refinement-created"
  const scene = await openScene(page, "orchestrator/" + (direct ? name : "tracking-inspector"), {
    theme,
    component: componentKey(test.info()),
  })
  if (!direct) await scene.act("preview", name)
  return scene
}

export const capture = async (
  target: Locator,
  info: TestInfo,
  options: { also?: readonly Locator[]; reopen?: Locator } = {},
) => {
  const page = target.page()
  await expect(target).toBeVisible()
  await target.scrollIntoViewIfNeeded()
  await page.mouse.move(0, 0)
  await expect(page.getByRole("tooltip")).toHaveCount(0)
  await expect(target).toBeInViewport()
  await info.attach("review-bounds", {
    body: JSON.stringify(await reviewBounds(target, options.also)),
    contentType: "application/json",
  })
  await info.attach("review-target", { body: target.toString(), contentType: "text/plain" })
  await info.attach("review-aria", {
    body: (await page.getByRole("document").ariaSnapshot()).slice(0, 8000),
    contentType: "text/plain",
  })
  await info.attach(info.title, {
    body: await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" }),
    contentType: "image/png",
  })
  await isolatedCapture(target, info, options.reopen)
}
