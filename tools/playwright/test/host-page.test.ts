import { afterAll, beforeAll, expect, test } from "bun:test"

import { type Browser, type BrowserServer, chromium, type Page } from "@playwright/test"
import { Effect } from "effect"

import { sceneBrowser } from "../src/components.ts"
import { freezePage, keepStyledSnapshots, STYLED_SNAPSHOTS } from "../src/host.ts"

// The Chromium of the visual suite, chosen by tools/visual. Without one, these page tests are
// skipped.
const executable = sceneBrowser()

// A cold browser on a hosted runner (Google Chrome on macos-latest) needs more than the 5 s a Bun
// hook gets by default. The launch has the bound of the tests, and its hook a margin over it so
// that a launch that gives up reports its own error.
const BROWSER_START_TIMEOUT = 30_000
// Connecting to the launched browser on loopback.
const BROWSER_CONNECT_TIMEOUT = 5_000
// Closing that browser can take more than 5 s as well. Past this bound, it is killed.
const BROWSER_CLOSE_TIMEOUT = 10_000
// Margin of a hook over the bounds it waits on.
const HOOK_MARGIN = 10_000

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
  "/animated.html": {
    type: "text/html",
    body: [
      "<!doctype html><html><head><style>",
      "@keyframes spin { to { transform: rotate(1turn) } }",
      ".spinner { animation: spin 2s infinite; transition: color 1s }",
      '</style></head><body><div class="spinner">Spinner</div></body></html>',
    ].join(""),
  },
  "/linked.html": {
    type: "text/html",
    body: [
      "<!doctype html><html><head>",
      '<link id="theme" rel="stylesheet" href="/css/first.css">',
      '</head><body><div class="box">Box</div></body></html>',
    ].join(""),
  },
  "/css/first.css": { type: "text/css", body: ".box { color: rgb(1, 2, 3) }" },
  "/css/second.css": { type: "text/css", body: ".box { color: rgb(4, 5, 6) }" },
  "/css/extra.css": { type: "text/css", body: ".box { background-color: rgb(7, 8, 9) }" },
}

let server: ReturnType<typeof Bun.serve> | undefined
// Launched as a server, which can be killed when closing it takes too long.
let browserServer: BrowserServer | undefined
let browser: Browser | undefined

beforeAll(
  async () => {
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
    browserServer = await chromium.launchServer({
      executablePath: executable,
      timeout: BROWSER_START_TIMEOUT,
    })
    browser = await chromium.connect(browserServer.wsEndpoint(), {
      timeout: BROWSER_CONNECT_TIMEOUT,
    })
  },
  BROWSER_START_TIMEOUT + BROWSER_CONNECT_TIMEOUT + HOOK_MARGIN,
)

// Closes the browser, or kills it when the close fails or takes BROWSER_CLOSE_TIMEOUT.
const closeOrKill = (launched: BrowserServer) =>
  Effect.runPromise(
    Effect.tryPromise(() => launched.close()).pipe(
      Effect.timeout(BROWSER_CLOSE_TIMEOUT),
      Effect.catch(() => Effect.promise(() => launched.kill())),
    ),
  )

afterAll(async () => {
  if (browserServer !== undefined) await closeOrKill(browserServer)
  await server?.stop(true)
}, BROWSER_CLOSE_TIMEOUT + HOOK_MARGIN)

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

const skip = executable === undefined

test.skipIf(skip)(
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

const FROZEN = "style[data-chatgpt-mod-freeze]"

test.skipIf(skip)(
  "the freeze is added once per document and again after a reload",
  async () => {
    const page = await open("/animated.html")
    const spinner = page.locator(".spinner")
    await freezePage(page)
    await freezePage(page)
    expect(await page.locator(FROZEN).count()).toBe(1)
    expect(
      await spinner.evaluate((node) => {
        const style = getComputedStyle(node)
        return [style.animationDuration, style.transitionProperty]
      }),
    ).toEqual(["0s", "none"])

    await page.reload()
    expect(await page.locator(FROZEN).count()).toBe(0)
    expect(await spinner.evaluate((node) => getComputedStyle(node).animationDuration)).toBe("2s")
    await freezePage(page)
    expect(await page.locator(FROZEN).count()).toBe(1)
    expect(await spinner.evaluate((node) => getComputedStyle(node).animationDuration)).toBe("0s")
    await page.close()
  },
  30_000,
)

/** A trace copy: the sheet it copies, its media, its rules and whether it follows its link. */
interface Copy {
  readonly sheet: string
  readonly media: string
  readonly rules: string
  readonly afterLink: boolean
}

const copiesIn = (page: Page): Promise<Array<Copy>> =>
  page.evaluate(() =>
    [...document.querySelectorAll("style")].flatMap((style) => {
      const href = style.dataset["chatgptModTraceCopy"]
      if (href === undefined) return []
      const link = style.previousElementSibling
      return [
        {
          sheet: new URL(href).pathname,
          media: style.media,
          rules: style.textContent.trim(),
          afterLink: link instanceof HTMLLinkElement && link.href === href,
        },
      ]
    }),
  )

// Waits about two seconds for the copies of the page to be the expected ones.
const copiesBecome = async (
  page: Page,
  expected: ReadonlyArray<Copy>,
  attempts = 100,
): Promise<void> => {
  const copies = await copiesIn(page)
  if (attempts === 0 || Bun.deepEquals(copies, expected)) {
    expect(copies).toEqual([...expected])
    return
  }
  await Bun.sleep(20)
  return copiesBecome(page, expected, attempts - 1)
}

const copyOf = (sheet: string, rules: string, media = ""): Copy => ({
  sheet,
  media,
  rules,
  afterLink: true,
})

test.skipIf(skip)(
  "each trace copy follows its link: new address, media, disabled, removed or added later",
  async () => {
    const page = await open("/linked.html")
    const first = copyOf("/css/first.css", ".box { color: rgb(1, 2, 3); }")
    const second = copyOf("/css/second.css", ".box { color: rgb(4, 5, 6); }")
    const extra = copyOf("/css/extra.css", ".box { background-color: rgb(7, 8, 9); }")
    // The script runs at the start of each test: running it again keeps one copy per link.
    await page.evaluate(STYLED_SNAPSHOTS)
    await page.evaluate(STYLED_SNAPSHOTS)
    expect(await copiesIn(page)).toEqual([first])
    const color = () => page.locator(".box").evaluate((node) => getComputedStyle(node).color)

    await page.evaluate(() =>
      document.querySelector("#theme")?.setAttribute("href", "/css/second.css"),
    )
    await copiesBecome(page, [second])
    expect(await color()).toBe("rgb(4, 5, 6)")

    await page.evaluate(() => document.querySelector("#theme")?.setAttribute("media", "print"))
    await copiesBecome(page, [{ ...second, media: "print" }])
    expect(await color()).toBe("rgb(0, 0, 0)")
    await page.evaluate(() => document.querySelector("#theme")?.removeAttribute("media"))
    await copiesBecome(page, [second])

    await page.evaluate(() => document.querySelector("#theme")?.setAttribute("disabled", ""))
    await copiesBecome(page, [])
    expect(await color()).toBe("rgb(0, 0, 0)")
    await page.evaluate(() => document.querySelector("#theme")?.removeAttribute("disabled"))
    await copiesBecome(page, [second])

    await page.evaluate(() => {
      const link = document.createElement("link")
      link.rel = "stylesheet"
      link.href = "/css/extra.css"
      document.head.append(link)
    })
    await copiesBecome(page, [second, extra])

    await page.evaluate(() => document.querySelector("#theme")?.remove())
    await copiesBecome(page, [extra])
    expect(await color()).toBe("rgb(0, 0, 0)")
    await page.close()
  },
  30_000,
)

test.skipIf(skip)(
  "the trace copies come back after a reload or a navigation, once per document",
  async () => {
    const page = await open("/linked.html")
    const first = copyOf("/css/first.css", ".box { color: rgb(1, 2, 3); }")
    await keepStyledSnapshots(page)
    await keepStyledSnapshots(page)
    expect(await copiesIn(page)).toEqual([first])

    await page.reload()
    await copiesBecome(page, [first])
    await page.goto(new URL("/linked.html?next", server?.url).href)
    await copiesBecome(page, [first])
    // The new document follows its links as the first one did.
    await page.evaluate(() =>
      document.querySelector("#theme")?.setAttribute("href", "/css/second.css"),
    )
    await copiesBecome(page, [copyOf("/css/second.css", ".box { color: rgb(4, 5, 6); }")])
    await page.close()
  },
  30_000,
)
