import { afterAll, beforeAll, expect, test } from "bun:test"

import { chromium, type Browser, type Page } from "@playwright/test"
import { unzipSync, strFromU8 } from "fflate"

import { reviewCount, reviewed } from "../src/export/selection.ts"
import { shot, session, png, state } from "./ui-fixtures.ts"

let browser: Browser
let script: string
let styles: string
const available = await Bun.file(chromium.executablePath()).exists()
if (!available && Bun.env["ATELIER_REQUIRE_CHROMIUM"] === "1")
  throw new Error("Atelier UI tests require Playwright Chromium")
beforeAll(async () => {
  if (!available) return
  const build = await Bun.build({
    entrypoints: [import.meta.dir + "/../src/ui/main.tsx", import.meta.dir + "/../src/ui/app.css"],
    target: "browser",
  })
  const [bundle, css] = build.outputs
  if (!bundle || !css) throw new Error("Missing UI bundle")
  script = await bundle.text()
  styles = await css.text()
  browser = await chromium.launch({ channel: "chromium" })
}, 30000)
afterAll(async () => {
  if (available) await browser.close()
}, 30000)

async function open(page: Page, shots = [shot], initial = state, sessions = [session]) {
  page.setDefaultTimeout(10000)
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === "/save" || path === "/export") return route.fallback()
    if (path.startsWith("/image/")) return route.fulfill({ body: png, contentType: "image/png" })
    if (path === "/data")
      return route.fulfill({
        json: { shots, entries: initial.entries, state: initial, sessions },
      })
    if (path === "/ui.js") return route.fulfill({ body: script, contentType: "text/javascript" })
    if (path === "/")
      return route.fulfill({
        body:
          "<style>" +
          styles +
          "</style>" +
          '<div id="root"></div><script type="module" src="/ui.js"></script>',
        contentType: "text/html",
      })
    return route.abort()
  })
  await page.goto("https://atelier.test/")
  await page.getByText("Atelier", { exact: true }).waitFor()
}
const drafts = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("atelier:outbox:"))
      .map((k) => JSON.parse(localStorage.getItem(k) ?? "null") as unknown),
  )
const scenario = (name: string, run: () => Promise<void>) => {
  test.skipIf(!available)(name, run, 30000)
}
scenario("an acknowledgement cannot clear another tab's draft, even across reload", async () => {
  const context = await browser.newContext()
  try {
    const a = await context.newPage()
    const b = await context.newPage()
    const gate = Promise.withResolvers<void>()
    await a.route("**/save", async (route) => {
      await gate.promise
      await route.fulfill({ json: state })
    })
    await b.route("**/save", (route) => route.fulfill({ status: 409 }))
    await open(a)
    await a.getByRole("button", { name: "Validé" }).click()
    await open(b)
    await b.getByRole("button", { name: "Modifier" }).click()
    await b.getByText(/Réessayer/u).waitFor()
    expect(await drafts(b)).toHaveLength(2)
    gate.resolve()
    await a.getByText("Sauvegardé").waitFor()
    const remaining = await drafts(b)
    expect(remaining).toHaveLength(1)
    expect(JSON.stringify(remaining[0])).toContain("change")
    await b.reload()
    await b.getByText(/Réessayer/u).waitFor()
    expect(await drafts(b)).toEqual(remaining)
  } finally {
    await context.close()
  }
})
scenario("an unavailable view stays in the recovered queue", async () => {
  const page = await browser.newPage()
  try {
    await page.route("**/save", (route) => route.fulfill({ status: 400 }))
    await open(page)
    await page.getByRole("button", { name: "Validé" }).click()
    await page.getByText(/Réessayer/u).waitFor()
    const original = await drafts(page)
    await open(page, [{ ...shot, id: "other" }])
    await page.getByText(/Réessayer/u).waitFor()
    expect(await drafts(page)).toEqual(original)
  } finally {
    await page.close()
  }
})

const approved = {
  hash: shot.hash,
  revision: 1,
  time: "",
  review: { decision: "approved", notes: [] },
}
const initialReview = { ...state, undo: "Décision", entries: { one: approved } }

scenario("editing during replay follows the already committed revision", async () => {
  const page = await browser.newPage()
  const gate = Promise.withResolvers<void>()
  try {
    await page.route("**/save", (route) => route.fulfill({ status: 503 }))
    await open(page)
    await page.getByRole("button", { name: "Validé" }).click()
    await page.getByText(/Réessayer/u).waitFor()
    const committed = { ...initialReview, session: { ...session, revision: 1 } }
    await page.route("**/save", async (route) => {
      await gate.promise
      await route.fulfill({ json: committed })
    })
    const replay = page.waitForRequest("**/save")
    await open(page, [shot], committed)
    expect((await replay).postDataJSON()).toMatchObject({ revision: 0 })
    await page.getByRole("button", { name: "Modifier" }).click()
    const next = page.waitForRequest("**/save")
    gate.resolve()
    expect((await next).postDataJSON()).toMatchObject({ revision: 1 })
    await page.getByText("Sauvegardé").waitFor()
  } finally {
    gate.resolve()
    await page.close()
  }
})

scenario("clearing the last decision drops its exclusion before acknowledgement", async () => {
  const page = await browser.newPage()
  const gate = Promise.withResolvers<void>()
  try {
    const excluded = { ...approved, review: { ...approved.review, excluded: true } }
    await page.route("**/save", async (route) => {
      await gate.promise
      await route.fulfill({ json: state })
    })
    await open(page, [shot], { ...state, entries: { one: excluded } })
    const first = page.waitForRequest("**/save")
    await page.getByRole("button", { name: "Validé" }).click()
    await first
    await page.getByRole("button", { name: "Modifier" }).click()
    const next = page.waitForRequest("**/save")
    gate.resolve()
    const edit: unknown = (await next).postDataJSON()
    expect(edit).toMatchObject({ action: { save: { review: { decision: "change" } } } })
    expect(edit).not.toHaveProperty("action.save.review.excluded", true)
  } finally {
    gate.resolve()
    await page.close()
  }
})

scenario("deleting a session removes its legacy and per-tab drafts only", async () => {
  const page = await browser.newPage()
  try {
    await open(page, [shot], state, [session, { ...session, id: "old", name: "Old" }])
    await page.route("**/sessions", (route) => route.fulfill({ json: session }))
    await page.evaluate(() => {
      for (const suffix of ["old", "old:a", "old:b", "older:a"])
        localStorage.setItem("atelier:outbox:" + suffix, JSON.stringify(suffix))
    })
    await page.getByTitle("Mes revues").click()
    page.once("dialog", (dialog) => {
      void dialog.accept()
    })
    const loaded = page.waitForEvent("load")
    await page.getByRole("button", { name: "Supprimer" }).last().click()
    await loaded
    expect(await drafts(page)).toEqual(["older:a"])
  } finally {
    await page.close()
  }
})

scenario("a solo deep link selects the isolated capture across projects", async () => {
  const page = await browser.newPage()
  try {
    const other = { ...session, id: "other", scope: "other" }
    const context = { ...shot, plugin: other.scope, id: "context", paired: true }
    const shots = [shot, context, { ...context, id: "solo", isolated: true }]
    await open(page, shots, state, [session, other])
    await page.route("**/data?*session=other*", (route) =>
      route.fulfill({
        json: {
          shots,
          entries: {},
          state: { ...state, session: other },
          sessions: [session, other],
        },
      }),
    )
    await page.goto("https://atelier.test/?mode=solo#context")
    await page.waitForURL(/session=other#solo$/u)
  } finally {
    await page.close()
  }
})

scenario("a pending undo prevents edits based on the old decision", async () => {
  const page = await browser.newPage()
  const gate = Promise.withResolvers<void>()
  try {
    await page.route("**/save", async (route) => {
      await gate.promise
      await route.fulfill({ json: state })
    })
    await open(page, [shot], initialReview)
    const edit = page.getByRole("button", { name: "Modifier" })
    await page.getByRole("button", { name: "Annuler" }).click()
    expect(await edit.isDisabled()).toBe(true)
    gate.resolve()
    await page.getByText("Sauvegardé").waitFor()
    expect(await edit.isEnabled()).toBe(true)
    expect(await page.getByRole("button", { name: "Validé" }).getAttribute("aria-pressed")).toBe(
      "false",
    )
  } finally {
    gate.resolve()
    await page.close()
  }
})

scenario("export waits for exclusions through conflict and retry", async () => {
  const page = await browser.newPage()
  const gate = Promise.withResolvers<void>()
  try {
    const excluded = { ...approved, review: { ...approved.review, excluded: true } }
    let retry = false
    await page.route("**/save", async (route) => {
      await gate.promise
      if (retry) return route.fulfill({ json: { ...state, entries: { one: excluded } } })
      retry = true
      return route.fulfill({ status: 409 })
    })
    await open(page, [shot], initialReview)
    const button = page.getByRole("button", { name: /Exporter/u })
    expect(await button.isEnabled()).toBe(true)
    await page.getByText("Récapitulatif").click()
    await page.getByLabel("Sélectionner First").check()
    await page.getByText("Exclure de l’export").click()
    await page.getByTitle("Fermer").click()
    expect(await button.isDisabled()).toBe(true)
    gate.resolve()
    await page.getByText(/Réessayer/u).waitFor()
    expect(await button.isDisabled()).toBe(true)
    const download = page.waitForEvent("download")
    await page.getByText("Télécharger le brouillon").click()
    const file = await download
    expect(file.suggestedFilename()).toBe("brouillon.json")
    expect(await Bun.file(await file.path()).json()).toEqual((await drafts(page))[0])
    expect(await button.isDisabled()).toBe(true)
    await page.getByText(/Réessayer/u).click()
    await page.getByText("Sauvegardé").waitFor()
    expect(await button.isDisabled()).toBe(true)
    expect(await button.textContent()).toBe("Exporter")
  } finally {
    gate.resolve()
    await page.close()
  }
})

scenario("component reset spans titles in the same file without isolation metadata", async () => {
  const page = await browser.newPage()
  try {
    const other = { ...shot, id: "two", group: "second", title: "Second" }
    const separate = { ...other, id: "three", file: "other.ts", group: "third", title: "Third" }
    await page.route("**/save", (route) => route.fulfill({ json: state }))
    await open(page, [shot, other, separate], {
      ...state,
      entries: { one: approved, two: approved, three: approved },
    })
    page.once("dialog", (dialog) => {
      void dialog.accept()
    })
    const save = page.waitForRequest("**/save")
    await page.getByText("Réinitialiser le composant").click()
    expect((await save).postDataJSON()).toMatchObject({
      action: { kind: "reset", ids: ["one", "two"] },
    })
  } finally {
    await page.close()
  }
})

scenario("switching from dark isolated to light falls back to context", async () => {
  const page = await browser.newPage()
  try {
    await open(page, [
      { ...shot, isolated: true },
      { ...shot, id: "light", theme: "light" },
    ])
    await page.getByTitle("Clair", { exact: true }).click()
    expect(await page.getByTitle("Clair", { exact: true }).getAttribute("aria-pressed")).toBe(
      "true",
    )
    expect(page.url()).toEndWith("#light")
  } finally {
    await page.close()
  }
})

scenario(
  "the exported archive includes annotation crops and paired renders but no excluded review",
  async () => {
    const page = await browser.newPage()
    try {
      const note = {
        id: "note",
        body: "Fix spacing",
        priority: "Normale",
        both: true,
        zone: { x: 0, y: 0, w: 1, h: 1 },
      }
      const one = { ...approved, review: { ...approved.review, notes: [note] } }
      const two = { ...approved, review: { ...approved.review, excluded: true } }
      await page.route("**/export", (route) => route.fulfill({ json: { path: "sample.zip" } }))
      await open(
        page,
        [shot, { ...shot, id: "two", theme: "light" }, { ...shot, id: "solo", isolated: true }],
        { ...state, entries: { one, two } },
      )
      await page.getByRole("button", { name: /Exporter/u }).click()
      const exportRequest = page.waitForRequest("**/export")
      await page.getByText("Créer le ZIP").click()
      const bytes = (await exportRequest).postDataBuffer()
      if (!bytes) throw new Error("Missing ZIP")
      const files = unzipSync(bytes)
      expect(files["001/original.png"]).toEqual(new Uint8Array(png))
      for (const name of ["annote", "zone-1", "isole", "autre-theme"]) {
        expect(files["001/" + name + ".png"]?.slice(0, 8)).toEqual(
          new Uint8Array(png.subarray(0, 8)),
        )
      }
      expect(strFromU8(files["PROMPT.md"] ?? new Uint8Array())).toContain(note.body)
      const items: unknown = JSON.parse(strFromU8(files["manifest.json"] ?? new Uint8Array()))
      expect(items).toHaveLength(1)
      expect(items).toMatchObject([{ session, shot, review: one.review }])
    } finally {
      await page.close()
    }
  },
)

scenario("a narrow header distinguishes saving from saved", async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 720 } })
  const gate = Promise.withResolvers<void>()
  try {
    await page.route("**/save", async (route) => {
      await gate.promise
      await route.fulfill({ json: initialReview })
    })
    await open(page)
    await page.getByRole("button", { name: "Validé" }).click()
    const status = page.getByRole("status")
    expect(await status.textContent()).toBe("Sauvegarde…")
    const pending = await status.innerHTML()
    const box = await status.boundingBox()
    expect(box?.width).toBeGreaterThan(0)
    expect(box?.x).toBeLessThan(800)
    gate.resolve()
    await page.getByTitle("Sauvegardé").waitFor()
    expect(await status.innerHTML()).not.toBe(pending.replace("Sauvegarde…", "Sauvegardé"))
  } finally {
    gate.resolve()
    await page.close()
  }
})

test("the header count skips render indexing and export reads each review once", () => {
  let reads = 0
  let groups = 0
  const shots = Array.from({ length: 100 }, (_, i) => ({
    ...shot,
    id: String(i),
    get group() {
      groups++
      return String(i)
    },
  }))
  const source = {
    shots,
    read: () => {
      reads++
      return { decision: "approved" as const, notes: [] }
    },
    snapshot: () => state,
  }
  expect(reviewCount(source, "demo")).toBe(100)
  expect(groups).toBe(0)
  reads = 0
  expect(reviewed(source, "demo")).toHaveLength(100)
  expect(reads).toBe(100)
  expect(groups).toBeLessThanOrEqual(300)
})
