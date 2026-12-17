import { expect } from "bun:test"

import { browser, open, scenario } from "./ui-browser.ts"
import { shot, state } from "./ui-fixtures.ts"
export function lifecycle() {
  historyScenario()
  deliveryScenario()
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
  scenario("history distinguishes exclusion and shows note priority and scope", async () => {
    const page = await browser.newPage()
    try {
      const notes = [
        { id: "1", body: "Aligner", priority: "Haute", both: true, zone: null },
        { id: "2", body: "Éclaircir", priority: "Faible", both: false, zone: null },
      ]
      const review = { decision: "change", notes }
      const first = { hash: shot.hash, revision: 1, time: "", review }
      const second = { ...first, revision: 2, review: { ...review, excluded: true } }
      await open(page)
      await page.route("**/history/**", (route) => route.fulfill({ json: [second, first] }))
      await page.getByRole("button", { name: "Historique" }).click()
      const revisions = page.getByRole("article")
      const included = await revisions.filter({ hasText: "Modifier · v1" }).innerText()
      const excluded = await revisions.filter({ hasText: "Modifier · v2" }).innerText()
      expect(included).not.toContain("Exclu de l’export")
      expect(excluded).toContain("Exclu de l’export")
      expect(excluded).toContain("Haute · deux thèmes")
      expect(excluded).toContain("Faible · ce thème")
    } finally {
      await page.close()
    }
  })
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
function deliveryScenario() {
  scenario("closing before export completes skips the abandoned download URL", async () => {
    const page = await browser.newPage()
    const release = Promise.withResolvers<void>()
    try {
      const one = {
        hash: shot.hash,
        revision: 1,
        time: "",
        review: { decision: "approved", notes: [] },
      }
      await open(page, [shot], { ...state, entries: { one } })
      await page.evaluate(() => {
        const create = URL.createObjectURL.bind(URL)
        URL.createObjectURL = (blob) => {
          if (blob instanceof Blob && blob.type === "application/zip") performance.mark("zip")
          return create(blob)
        }
      })
      await page.route("**/export", async (route) => {
        await release.promise
        await route.fulfill({ json: { path: "sample.zip" } })
      })
      const generate = async () => {
        await page.getByRole("button", { name: /Exporter/u }).click()
        await page.getByText("Créer le ZIP").click()
      }
      const request = page.waitForRequest("**/export")
      await generate()
      const pending = await request
      await page.keyboard.press("Escape")
      await page.getByRole("dialog").waitFor({ state: "detached" })
      release.resolve()
      await (await pending.response())?.finished()
      await generate()
      await page.getByRole("link", { name: "Télécharger le ZIP" }).waitFor()
      expect(await page.evaluate(() => performance.getEntriesByName("zip").length)).toBe(1)
    } finally {
      release.resolve()
      await page.close()
    }
  })
}
