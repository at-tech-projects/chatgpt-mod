import { type Browser, chromium, type Page, test } from "@playwright/test"
import { Effect, FileSystem, Path } from "effect"

import { DesktopError } from "./errors.ts"
import { type HostState, hostState, SETTLED } from "./host.ts"
import type { LaunchOutput } from "./patcher.ts"
import { registerSurfaceEngine } from "./surface.ts"

/** A Promise step of the harness, failing with a DesktopError that names it. */
export const promise = <A>(message: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) => new DesktopError({ message: message + ": " + String(error) }),
  })

/** Attaches a file to the running test or hook, when there is one. */
export const attachToReport = async (name: string, path: string, contentType: string) => {
  try {
    await test.info().attach(name, { path, contentType })
  } catch {
    // Outside a test (startDesktop used from a script): the file is enough.
  }
}

const mainPage = (browser: Browser) =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const page = browser
        .contexts()
        .flatMap((context) => context.pages())
        .find((candidate) => candidate.url().startsWith("app://-/index.html"))
      if (page !== undefined) return page
      yield* Effect.sleep("500 millis")
    }
    return yield* new DesktopError({ message: "no app:// page on the debug port" })
  })

const DEVTOOLS_LINE =
  /DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser\/[\w-]+)/gu

/**
 * The browser endpoint the copy announced on `port` in its launch log, or undefined. Chromium
 * prints it once it listens. Its id is unique to this copy: another process that took the port
 * meanwhile can neither print this line in this log nor answer on this endpoint.
 */
export const devtoolsEndpoint = (log: string, port: number) =>
  [...log.matchAll(DEVTOOLS_LINE)].find((match) => Number(match[2]) === port)?.[1]

/** Waits for the copy to announce its debug endpoint in the launch log of this run. */
const announcedEndpoint = (launched: LaunchOutput) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const log = yield* fs.readFileString(launched.log).pipe(Effect.orElseSucceed(() => ""))
      const endpoint = devtoolsEndpoint(log, launched.port)
      if (endpoint !== undefined) return endpoint
      yield* Effect.sleep("250 millis")
    }
    return yield* new DesktopError({
      message:
        "the copy did not open its debug port " +
        String(launched.port) +
        ", which another process may hold. See " +
        launched.log,
    })
  })

/** Why the window cannot resolve surfaces, or undefined when its host can. */
export const hostFailure = (state: HostState) =>
  state === "ready"
    ? undefined
    : new DesktopError({
        message:
          state === "none"
            ? "no host in the window: the loader did not start in the page or was refused. Read loader.log in the logs kept for this run, also attached to the report"
            : "host without locate: the loader in dist/ is older, run bun run build",
      })

/** Waits for the plugins to settle, then checks that the host resolves surfaces. */
const readyHost = (page: Page) =>
  Effect.gen(function* () {
    // A plugin waiting for a service that never comes stays pending, and a window without host
    // never settles: go on after the delay.
    yield* promise("host", () =>
      page.waitForFunction(SETTLED, undefined, { timeout: 20_000 }),
    ).pipe(Effect.ignore)
    const failure = hostFailure(yield* promise("host", () => hostState(page)))
    if (failure !== undefined) return yield* failure
  })

export interface AttachOptions {
  readonly theme?: "dark" | "light" | undefined
  readonly viewport?: { readonly width: number; readonly height: number } | undefined
  /** Title of the trace in the viewer, and the file it is written to. */
  readonly title: string
  readonly traceFile: string
}

/** Connects Playwright to the copy, settles the page and records a trace of the run. */
export const attach = (launched: LaunchOutput, options: AttachOptions) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* promise("selector engine", registerSurfaceEngine)
    const endpoint = yield* announcedEndpoint(launched)
    const browser = yield* Effect.acquireRelease(
      promise("connectOverCDP", () => chromium.connectOverCDP(endpoint)),
      // Disconnects only: the patcher stops the copy.
      (connected) => Effect.promise(() => connected.close()).pipe(Effect.ignore),
    )
    const page = yield* mainPage(browser)
    yield* readyHost(page)
    yield* promise("emulation", async () => {
      await page.emulateMedia({ colorScheme: options.theme ?? "dark", reducedMotion: "reduce" })
      await page.setViewportSize(options.viewport ?? { width: 1280, height: 800 })
    })
    yield* fs.makeDirectory(path.dirname(options.traceFile), { recursive: true })
    const context = page.context()
    // Playwright UI mode may already trace this context: then its own trace is kept.
    const tracing = yield* promise("tracing", () =>
      context.tracing.start({ screenshots: true, snapshots: true, title: options.title }),
    ).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    )
    if (tracing)
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => context.tracing.stop({ path: options.traceFile })).pipe(Effect.ignore),
      )
    return page
  })
