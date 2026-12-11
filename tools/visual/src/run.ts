import { captureScreenshot, type CdpSession, evaluateOn } from "@chatgpt-mod/cdp"
import { Effect, FileSystem, Path, Schema } from "effect"

import { findBrowser, launchBrowser } from "./browser.ts"
import { buildPage } from "./build.ts"
import { comparePngs } from "./compare.ts"
import { type Scenario, SCENARIOS } from "./scenarios.ts"
import { ThemeFixture } from "./snapshot.ts"

export interface VisualOptions {
  /** Write the captures as the new references instead of comparing. */
  readonly update: boolean
  /** Only scenarios whose name contains this text. */
  readonly only: string | undefined
}

const WIDTH = 960
const READY = "globalThis.__visualReady === true"
const HEIGHT = "Math.ceil(document.documentElement.getBoundingClientRect().height)"
const SETTLE = "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))"

const metrics = (session: CdpSession, height: number) =>
  session.send("Emulation.setDeviceMetricsOverride", {
    width: WIDTH,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  })

const waitReady = (session: CdpSession) =>
  Effect.gen(function* () {
    for (let poll = 0; poll < 100; poll += 1) {
      if ((yield* evaluateOn(session, READY)) === true) return
      yield* Effect.sleep("50 millis")
    }
  })

/** Loads the page on one scenario, sizes the viewport to the content, acts, then captures. */
const capture = (session: CdpSession, page: string, scenario: Scenario) =>
  Effect.gen(function* () {
    yield* metrics(session, 800)
    const url = `file:///${page.replaceAll("\\", "/")}?tab=${scenario.tab}&theme=${scenario.theme}`
    yield* session.send("Page.navigate", { url })
    yield* Effect.sleep("100 millis")
    yield* waitReady(session)
    const height = yield* evaluateOn(session, HEIGHT).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.Int)),
    )
    yield* metrics(session, Math.max(height, 200))
    if (scenario.action !== undefined) yield* evaluateOn(session, scenario.action)
    yield* evaluateOn(session, SETTLE)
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

/**
 * The visual regression suite: renders the preview gallery with the frozen Codex theme in a
 * headless Chromium, captures every scenario and compares it to its reference (or updates it).
 */
export const runVisual = (root: string, options: VisualOptions) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dirs = {
      references: path.join(root, "references"),
      output: path.join(root, ".output"),
    }
    const fixtureText = yield* fs.readFileString(path.join(root, "fixtures", "codex-theme.json"))
    const fixture = yield* Schema.decodeEffect(Schema.fromJsonString(ThemeFixture))(fixtureText)
    yield* fs.makeDirectory(dirs.output, { recursive: true })
    yield* fs.makeDirectory(dirs.references, { recursive: true })
    const page = yield* buildPage(fixture, path.join(dirs.output, "page"))
    const session = yield* launchBrowser(yield* findBrowser, path.join(dirs.output, "profile"))
    const scenarios = SCENARIOS.filter(
      (item) => options.only === undefined || item.name.includes(options.only),
    )
    const outcomes = yield* Effect.forEach(scenarios, (scenario) =>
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
