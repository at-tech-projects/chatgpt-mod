import type { Locator } from "@playwright/test"

// Full-page PNGs start at the document origin, even after scrolling to the target.
export const reviewBounds = async (target: Locator, others: readonly Locator[] = []) => {
  const boxes = await Promise.all(
    [target, ...others].map(async (locator) => {
      const rect = await locator.boundingBox()
      if (!rect || rect.width <= 0 || rect.height <= 0)
        throw new Error("Missing review target: " + locator.toString())
      return rect
    }),
  )
  const offset = await target.page().evaluate(() => ({ x: window.scrollX, y: window.scrollY }))
  const left = Math.min(...boxes.map((b) => b.x))
  const top = Math.min(...boxes.map((b) => b.y))
  return {
    x: left + offset.x,
    y: top + offset.y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - left,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - top,
  }
}
