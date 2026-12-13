import { captureScreenshot, type CdpSession, evaluateOn } from "@chatgpt-mod/cdp"
import { Effect, FileSystem, Path, Schedule, Schema } from "effect"

import { files } from "../platform.ts"
import { buildPage } from "../scenarios/build.ts"
import { type Scenario, selectScenarios, VisualRegression } from "../scenarios/scenarios.ts"
import { ThemeFixture } from "../snapshot.ts"
import { findBrowser, launchBrowser } from "./browser.ts"
import { comparePngs } from "./compare.ts"

export interface VisualOptions {
  /** Write the captures as the new references instead of comparing. */
  readonly update: boolean
  /** Only scenarios whose name contains this text. */
  readonly only: string | undefined
}

const WIDTH = 960
const HEIGHT = "Math.ceil(document.documentElement.getBoundingClientRect().height)"
const SETTLE = "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))"
// testCore mounts directly under body. An empty shell or a hidden control is not a capture.
const CONTENT = `[document.body, ...document.body.querySelectorAll("*")].some(element => {
  if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
  const box = element.getBoundingClientRect()
  if (!box.width || !box.height || box.bottom <= 0 || box.right <= 0 ||
      box.top >= innerHeight || box.left >= innerWidth) return false
  return element.matches("svg,img,canvas,video,input,select,textarea") ||
    [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())
})`

const metrics = (session: CdpSession, height: number) =>
  session.send("Emulation.setDeviceMetricsOverride", {
    width: WIDTH,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  })

const waitReady = (session: CdpSession, url: string, name: string) =>
  evaluateOn(
    session,
    `location.href === ${JSON.stringify(url)} && globalThis.__visualReady === true`,
  ).pipe(
    Effect.repeat({ schedule: Schedule.spaced("50 millis"), until: (ready) => ready === true }),
    Effect.timeoutOrElse({
      duration: "5 seconds",
      orElse: () =>
        Effect.fail(new VisualRegression({ message: `visual scenario timed out: ${name}` })),
    }),
  )

/** Only gallery tabs grow to content height. Plugin surfaces use the fixed 960 × 800 viewport. */
const capture = (session: CdpSession, page: string, scenario: Scenario) =>
  Effect.gen(function* () {
    yield* metrics(session, 800)
    const url = yield* (yield* Path.Path).toFileUrl(page)
    if (scenario.plugin === undefined) url.searchParams.set("tab", scenario.tab)
    url.searchParams.set("theme", scenario.theme)
    yield* session.send("Page.navigate", { url: url.href })
    yield* Effect.sleep("100 millis")
    yield* waitReady(session, url.href, scenario.name)
    if (scenario.plugin === undefined) {
      const height = yield* evaluateOn(session, HEIGHT).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Schema.Int)),
      )
      yield* metrics(session, Math.max(height, 200))
      if (scenario.action !== undefined) yield* evaluateOn(session, scenario.action)
    }
    yield* evaluateOn(session, SETTLE)
    if ((yield* evaluateOn(session, CONTENT)) !== true) {
      return yield* new VisualRegression({ message: `empty visual scenario: ${scenario.name}` })
    }
    return yield* captureScreenshot(session)
  })

interface Outcome {
  readonly name: string
  readonly status: "updated" | "match" | "mismatch" | "missing-reference"
  readonly detail: string
}

const check = (
  session: CdpSession,
  dirs: { readonly references: string; readonly output: string },
  scenario: Scenario,
  actual: Uint8Array,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const reference = path.join(dirs.references, `${scenario.name}.png`)
    if (!(yield* fs.exists(reference))) {
      yield* fs.writeFile(path.join(dirs.output, `${scenario.name}.actual.png`), actual)
      return {
        name: scenario.name,
        status: "missing-reference",
        detail: "run visual:update",
      } satisfies Outcome
    }
    const result = yield* comparePngs(session, yield* fs.readFile(reference), actual)
    if (result.ok)
      return { name: scenario.name, status: "match", detail: `${result.diff} px` } satisfies Outcome
    yield* fs.writeFile(path.join(dirs.output, `${scenario.name}.actual.png`), actual)
    if (result.diffPng !== null) {
      yield* fs.writeFile(path.join(dirs.output, `${scenario.name}.diff.png`), result.diffPng)
    }
    const detail =
      result.diff < 0
        ? `size ${result.width}x${result.height}, reference ${result.sizeOf.join("x")}`
        : `${result.diff} px differ (${(result.ratio * 100).toFixed(3)} %)`
    return { name: scenario.name, status: "mismatch", detail } satisfies Outcome
  })

/** Bundle each selected entry once, before starting Chromium or touching any references. */
const buildPages = (fixture: ThemeFixture, output: string, scenarios: readonly Scenario[]) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const pages: Array<{ page: string; scenario: Scenario }> = []
    for (const [plugin, group] of Map.groupBy(scenarios, (item) => item.plugin)) {
      const dir = path.join(output, "page", plugin?.name ?? "")
      const page = yield* buildPage(fixture, dir, plugin?.entry)
      for (const scenario of group) pages.push({ page, scenario })
    }
    return pages
  })

export const runVisual = (root: string, options: VisualOptions) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const scenarios = yield* selectScenarios(path.resolve(root, "../.."), options.only)
    const dirs = {
      references: path.join(root, files.references),
      output: path.join(root, files.output),
    }
    const fixtureText = yield* fs.readFileString(path.join(root, "fixtures", files.theme))
    const fixture = yield* Schema.decodeEffect(Schema.fromJsonString(ThemeFixture))(fixtureText)
    const pages = yield* buildPages(fixture, dirs.output, scenarios)
    yield* fs.makeDirectory(dirs.references, { recursive: true })
    const session = yield* launchBrowser(yield* findBrowser, path.join(dirs.output, "profile"))
    const outcomes = yield* Effect.forEach(pages, ({ page, scenario }) =>
      Effect.gen(function* () {
        const actual = yield* capture(session, page, scenario)
        if (!options.update) return yield* check(session, dirs, scenario, actual)
        yield* fs.writeFile(path.join(dirs.references, `${scenario.name}.png`), actual)
        return {
          name: scenario.name,
          status: "updated",
          detail: `${actual.length} bytes`,
        } satisfies Outcome
      }),
    )
    const failed = outcomes.filter(
      (item) => item.status === "mismatch" || item.status === "missing-reference",
    )
    return { fixture: fixture.appVersion, ok: failed.length === 0, outcomes, output: dirs.output }
  }).pipe(Effect.scoped)
