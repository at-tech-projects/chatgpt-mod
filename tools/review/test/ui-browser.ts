import { afterAll, beforeAll, test } from "bun:test"

import { chromium, type Browser, type Page } from "@playwright/test"

import { shot, session, png, state } from "./ui-fixtures.ts"

export let browser: Browser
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

export async function open(page: Page, shots = [shot], initial = state, sessions = [session]) {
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
export const scenario = (name: string, run: () => Promise<void>) => {
  test.skipIf(!available)(name, run, 30000)
}
