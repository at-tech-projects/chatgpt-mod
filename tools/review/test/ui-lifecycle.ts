import { expect } from "bun:test"

import { browser, open, scenario } from "./ui-browser.ts"
import { shot } from "./ui-fixtures.ts"
export function lifecycle() {
  scenario(
    "fragment navigation selects the linked variant across filters and browser back",
    async () => {
      const page = await browser.newPage()
      try {
        await open(page, [
          shot,
          { ...shot, id: "two", title: "Second", theme: "light", isolated: true },
        ])
        await page.getByLabel("Rechercher").fill("First")
        await page.goto("https://atelier.test/?session=demo#two")
        await page.getByRole("heading", { name: "Second" }).waitFor()
        expect(await page.getByLabel("Rechercher").inputValue()).toBe("")
        await page.goBack()
        await page.getByRole("heading", { name: "First" }).waitFor()
      } finally {
        await page.close()
      }
    },
  )
}
