import { expect, type TestInfo, type Locator } from "@playwright/test"
import { Schema } from "effect"

import { repositoryPath } from "./platform.ts"

export const componentKey = (info: TestInfo) => {
  const path = repositoryPath(info.file).split("/test/playwright/")[1] ?? ""
  const parts = path.replace(/\.component\.pw\.ts$/u, "").split("/")
  const name = parts.pop() ?? ""
  return parts.join("/") + ":" + name
}
const identity = Schema.decodeUnknownSync(
  Schema.Struct({ name: Schema.String, source: Schema.String }),
)
declare global {
  interface Window {
    __isolateComponent: (element: Element) => unknown
  }
}

const details = (target: Locator) =>
  target.evaluate((el) => {
    const style = getComputedStyle(el)
    return {
      tag: el.localName,
      role: el.getAttribute("role"),
      label: el.getAttribute("aria-label"),
      font: style.fontFamily,
      size: style.fontSize,
      color: style.color,
      background: style.backgroundColor,
      display: style.display,
    }
  })

export const isolatedCapture = async (target: Locator, info: TestInfo, reopen?: Locator) => {
  const page = target.page()
  const context = await details(target)
  const component = identity(await target.evaluate((el) => window.__isolateComponent(el)))
  const region = page.getByRole("region", {
    name: "Composant isolé · " + component.name,
    exact: true,
  })
  if (reopen) {
    await reopen.click({ timeout: 2500 })
    await page.mouse.move(0, 0)
    await expect(target).toBeVisible({ timeout: 2500 })
  }
  const dialog = page.getByRole("dialog").first()
  await settled(page)
  const modal = await dialog.isVisible()
  const visible = modal ? dialog : region
  await expect(visible).toBeVisible({ timeout: 2000 })
  if (!modal && !(await page.getByRole("menu").isVisible())) {
    const rect = await visible.boundingBox()
    if (!rect) throw new Error("Missing isolated component")
    await page.setViewportSize({
      width: Math.ceil(rect.width) + 48,
      height: Math.ceil(rect.height) + 48,
    })
  }
  await expect(visible).toBeVisible()
  const error = await page.evaluate<string | null>("globalThis.__scene.error")
  if (error !== null) throw new Error(error)
  const anchor = (await target.count()) === 1 && (await target.isVisible()) ? target : visible
  await info.attach("review-component", {
    body: JSON.stringify({
      ...component,
      context,
      isolated: await details(anchor),
      selector: anchor.toString(),
      aria: (await page.locator("body").ariaSnapshot()).slice(0, 8000),
      url: page.url(),
    }),
    contentType: "application/json",
  })
  await info.attach("review-isolated", {
    body: await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" }),
    contentType: "image/png",
  })
}

function settled(page: ReturnType<Locator["page"]>) {
  return page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve()
        })
      })
    })
  })
}
