import { expect } from "bun:test"

import { browser, open, scenario } from "./ui-browser.ts"
import { shot } from "./ui-fixtures.ts"

export function comparison() {
  scenario("comparison keeps both captures at the same scale from fit to actual size", async () => {
    const page = await browser.newPage()
    try {
      await open(page, [{ ...shot, width: 200, height: 100, previous: "before" }])
      await page.route("**/image/before", (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"/>',
        }),
      )
      await page.getByTitle("Comparer les versions").click()
      const before = page.getByAltText("Avant")
      await before.evaluate((image: HTMLImageElement) => image.decode())
      const current = page.locator(".sheet")
      const checkSize = async (title: string, zoom: number) => {
        await page.getByTitle(title, { exact: true }).click()
        expect(await before.boundingBox()).toMatchObject({
          width: 160 * zoom,
          height: Math.round(100 * zoom),
        })
        expect(await current.boundingBox()).toMatchObject({
          width: Math.round(200 * zoom),
          height: Math.round(100 * zoom),
        })
      }
      await checkSize("Taille réelle", 1)
      await checkSize("Agrandir", 1.15)
      await checkSize("Ajuster", 1)
      await page.locator(".sheets").evaluate((grid) => {
        grid.style.width = "198px"
      })
      expect(await before.boundingBox()).toMatchObject({ width: 80, height: 50 })
      expect(await current.boundingBox()).toMatchObject({ width: 100, height: 50 })
    } finally {
      await page.close()
    }
  })
}
