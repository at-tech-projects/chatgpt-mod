import { expect } from "bun:test"

import { browser, open, scenario } from "./ui-browser.ts"
import { shot, state } from "./ui-fixtures.ts"
export function lifecycle() {
  historyScenario()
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
function historyScenario() {
  scenario("open history refreshes after a confirmed edit", async () => {
    const page = await browser.newPage()
    try {
      const first = {
        hash: shot.hash,
        revision: 1,
        time: "",
        review: { decision: "approved", notes: [] },
      }
      const second = { ...first, revision: 2, review: { decision: "change", notes: [] } }
      const saved = (entry: typeof first) => ({
        ...state,
        session: { ...state.session, revision: entry.revision },
        entries: { one: entry },
      })
      await open(page, [shot], saved(first))
      let rows = [first]
      await page.route("**/history/**", (route) => route.fulfill({ json: rows }))
      await page.route("**/save", (route) => {
        rows = [second, first]
        return route.fulfill({ json: saved(second) })
      })
      await page.getByRole("button", { name: "Historique" }).click()
      await page.getByText("Validé · v1").waitFor()
      await page.getByRole("button", { name: "Modifier" }).click()
      await page.getByText("Sauvegardé").waitFor()
      await page.getByText("Modifier · v2").waitFor()
      expect(await page.getByText("Validé · v1").count()).toBe(1)
    } finally {
      await page.close()
    }
  })
}
