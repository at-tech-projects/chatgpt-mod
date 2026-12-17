import { expect } from "bun:test"

import { browser, open, scenario } from "./ui-browser.ts"
import { shot, state } from "./ui-fixtures.ts"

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
      await page.locator(".sheets").evaluate((grid) => {
        grid.style.width = "90px"
      })
      expect(await current.boundingBox()).toMatchObject({ width: 40, height: 20 })
      await checkSize("Réduire", 0.2)
    } finally {
      await page.close()
    }
  })
}

const note = {
  id: "marker",
  body: "Adjust spacing",
  priority: "Normale",
  both: false,
  zone: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 },
}
const annotated = {
  ...state,
  entries: {
    one: { hash: shot.hash, revision: 1, time: "", review: { decision: "change", notes: [note] } },
  },
}

export function gestures() {
  for (const previous of [null, "before"]) {
    const surface = previous === null ? "an existing rectangle" : "the previous capture"
    scenario(`hand mode pans across ${surface} without adding a note`, async () => {
      const page = await browser.newPage()
      try {
        await open(page, [{ ...shot, width: 1600, height: 1000, previous }], annotated)
        if (previous !== null) {
          await page.route("**/image/before", (route) =>
            route.fulfill({
              contentType: "image/svg+xml",
              body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"/>',
            }),
          )
          await page.getByTitle("Comparer les versions").click()
          await page.getByAltText("Avant").evaluate((image: HTMLImageElement) => image.decode())
        }
        await page.getByTitle("Taille réelle").click()

        const canvas = page.locator(".canvas")
        const bounds = await canvas.boundingBox()
        if (!bounds) throw new Error("Missing canvas")
        const drag = async () => {
          await page.mouse.move(bounds.x + 340, bounds.y + 250)
          await page.mouse.down()
          await page.mouse.move(bounds.x + 150, bounds.y + 120, { steps: 10 })
          await page.mouse.up()
        }
        if (previous !== null) {
          await drag()
          expect(await page.locator("textarea").count()).toBe(1)
        }
        await page.getByTitle("Déplacer", { exact: true }).click()
        await drag()
        expect(await canvas.evaluate((el) => [el.scrollLeft, el.scrollTop])).toEqual([190, 130])
        expect(await page.locator("textarea").count()).toBe(1)
      } finally {
        await page.close()
      }
    })
  }
}
export function markerSelection() {
  scenario("selecting the same marker reopens its comment from history every time", async () => {
    const page = await browser.newPage()
    try {
      await open(page, [{ ...shot, width: 200, height: 100 }], annotated)
      await page.route("**/history/**", (route) => route.fulfill({ json: [] }))
      const reopen = async () => {
        await page.getByTitle("Historique", { exact: true }).click()
        await page.getByText("Aucune révision.").waitFor()
        await page.getByRole("button", { name: "Repère 1" }).click()
        expect(await page.locator("textarea:focus").inputValue()).toBe(note.body)
      }
      await reopen()
      await reopen()
    } finally {
      await page.close()
    }
  })
}
