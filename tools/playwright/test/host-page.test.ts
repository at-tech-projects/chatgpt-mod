import { afterAll, beforeAll, expect, test } from "bun:test"

import { type Browser, chromium, type Page } from "@playwright/test"

import { sceneBrowser } from "../src/components.ts"
import { STYLED_SNAPSHOTS } from "../src/host.ts"

// The Chromium of the visual suite, chosen by tools/visual. Without one, these page tests are
// skipped.
const executable = sceneBrowser()

// A small site on loopback: one page per test and the stylesheets it links.
const files: Record<string, { readonly type: string; readonly body: string }> = {
  "/styled.html": {
    type: "text/html",
    body: [
      "<!doctype html><html><head>",
      '<link rel="stylesheet" href="/css/frame.css">',
      "</head><body>",
      '<svg width="0" height="0"><filter id="blur"><feGaussianBlur stdDeviation="4"/></filter></svg>',
      '<div class="box">Styled</div><div class="blurred">Blurred</div>',
      "</body></html>",
    ].join(""),
  },
  "/css/frame.css": {
    type: "text/css",
    body: [
      "body { margin: 0; font: 16px sans-serif }",
      ".box { width: 120px; height: 60px; background: url(dot.svg) 0 0 / 20px 20px }",
      ".blurred { width: 120px; height: 60px; background: teal; filter: url(#blur) }",
    ].join("\n"),
  },
  "/css/dot.svg": {
    type: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8" fill="crimson"/></svg>',
  },
}

let server: ReturnType<typeof Bun.serve> | undefined
let browser: Browser | undefined

beforeAll(async () => {
  if (executable === undefined) return
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      const file = files[new URL(request.url).pathname]
      return file === undefined
        ? new Response("not found", { status: 404 })
        : new Response(file.body, { headers: { "content-type": file.type } })
    },
  })
  browser = await chromium.launch({ executablePath: executable })
})

afterAll(async () => {
  await browser?.close()
  await server?.stop(true)
})

// A fresh page on one file of the site, at scale 1.
const open = async (file: string): Promise<Page> => {
  if (browser === undefined || server === undefined) throw new Error("no browser")
  const page = await browser.newPage({
    viewport: { width: 320, height: 200 },
    deviceScaleFactor: 1,
  })
  await page.goto(new URL(file, server.url).href)
  return page
}

test.skipIf(executable === undefined)(
  "the trace copy of the stylesheets leaves the window unchanged, url(#id) included",
  async () => {
    const page = await open("/styled.html")
    const before = await page.screenshot()
    await page.evaluate(STYLED_SNAPSHOTS)
    const copy = page.locator("style[data-chatgpt-mod-trace-copy]")
    expect(await copy.count()).toBe(1)
    const rules = await copy.textContent()
    expect(rules).toContain('url("' + new URL("/css/dot.svg", server?.url).href + '")')
    expect(rules).toContain('url("#blur")')
    expect((await page.screenshot()).equals(before)).toBe(true)
    await page.close()
  },
  30_000,
)
