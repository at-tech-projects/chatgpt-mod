import {
  type ModelReply,
  type ModelRequest,
  reply,
  type ScriptedModel,
  startScriptedModel,
} from "@chatgpt-mod/scripted-model"
import { BunServices } from "@effect/platform-bun"
import { type Browser, chromium, type Locator, type Page, test } from "@playwright/test"
import { Effect, Exit, FileSystem, Option, Path, Schema, Scope } from "effect"

import { freezePage } from "./capture.ts"
import { DesktopError } from "./errors.ts"
import { hostDiagnostics, hostLocates, SETTLED } from "./host.ts"
import { launchRun } from "./launch.ts"
import { outputDir, platformName } from "./platform.ts"
import { registerSurfaceEngine, surfaceSelector, type SurfaceTarget } from "./surface.ts"

export interface DesktopOptions {
  /** Rules of the scripted model. Default: a short fixed text for every request. */
  readonly respond?: (request: ModelRequest) => ModelReply | Promise<ModelReply>
  /** Extra regular files for the disposable Codex home (config.toml and auth.json are written). */
  readonly seed?: Readonly<Record<string, string>>
  readonly theme?: "dark" | "light"
  readonly viewport?: { readonly width: number; readonly height: number }
  /** Also load the example plugins. */
  readonly examples?: boolean
  /** Show the first-run questionnaire instead of skipping it. Default: false. */
  readonly onboarding?: boolean
  /** Name of the trace file under tools/playwright/.output/traces/. */
  readonly trace?: string
}

export interface DesktopRun {
  /** Main window of the copy (app://-/index.html). */
  readonly page: Page
  readonly model: ScriptedModel
  /** Identity of the disposable launch, for stop --run and its logs. */
  readonly run: string
  readonly port: number
  readonly profileDir: string
  /** Adapter profile chosen for this build. */
  readonly profile: string
  /** Playwright locator of a plugin surface, resolved by the host of the page. */
  readonly surface: (target: SurfaceTarget) => Locator
  /** Stops animations, transitions and the caret before a capture. */
  readonly freeze: () => Promise<void>
  /** Name for toHaveScreenshot, filed under the adapter profile of the build. */
  readonly snapshot: (name: string) => ReadonlyArray<string>
  /** Captures a surface for review: written to the outputs and attached to the test report. */
  readonly capture: (target: SurfaceTarget, name: string) => Promise<string>
  readonly diagnostics: () => Promise<unknown>
}

export interface DesktopSession extends DesktopRun {
  readonly stop: () => Promise<void>
}

const defaultReply = () => reply.text("Réponse scriptée.")

const promise = <A>(message: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) => new DesktopError({ message: message + ": " + String(error) }),
  })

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

/** Waits for the plugins to settle, then checks that the host resolves surfaces. */
const readyHost = (page: Page) =>
  Effect.gen(function* () {
    // A plugin waiting for a service that never comes stays pending: go on after the delay.
    yield* promise("host", () =>
      page.waitForFunction(SETTLED, undefined, { timeout: 20_000 }),
    ).pipe(Effect.ignore)
    if (!(yield* promise("host", () => hostLocates(page))))
      return yield* new DesktopError({
        message: "host without locate: the loader in dist/ is older, run bun run build",
      })
  })

const Diagnostics = Schema.Struct({ profile: Schema.String })

const slug = (value: string) =>
  value
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[^a-zA-Z0-9._-]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")
    .toLowerCase() || "run"

type Launched = Effect.Success<ReturnType<typeof launchRun>>

/** Connects Playwright to the copy, settles the page and records a trace of the run. */
const attach = (launched: Launched, options: DesktopOptions) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* promise("selector engine", registerSurfaceEngine)
    const browser = yield* Effect.acquireRelease(
      promise("connectOverCDP", () =>
        chromium.connectOverCDP("http://127.0.0.1:" + String(launched.port)),
      ),
      // Disconnects only: the patcher stops the copy.
      (connected) => Effect.promise(() => connected.close()).pipe(Effect.ignore),
    )
    const page = yield* mainPage(browser)
    yield* readyHost(page)
    yield* promise("emulation", async () => {
      await page.emulateMedia({ colorScheme: options.theme ?? "dark", reducedMotion: "reduce" })
      await page.setViewportSize(options.viewport ?? { width: 1280, height: 800 })
    })
    const traces = path.join(outputDir, "traces")
    yield* fs.makeDirectory(traces, { recursive: true })
    const context = page.context()
    const title = options.trace ?? launched.run
    // Playwright UI mode may already trace this context: then its own trace is kept.
    const tracing = yield* promise("tracing", () =>
      context.tracing.start({ screenshots: true, snapshots: true, title }),
    ).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    )
    if (tracing)
      yield* Effect.addFinalizer(() =>
        Effect.promise(() =>
          context.tracing.stop({ path: path.join(traces, slug(title) + ".zip") }),
        ).pipe(Effect.ignore),
      )
    return page
  })

const acquire = (options: DesktopOptions) =>
  Effect.gen(function* () {
    const model = yield* Effect.acquireRelease(
      Effect.sync(() => startScriptedModel(options.respond ?? defaultReply)),
      (server) => Effect.promise(() => server.close()),
    )
    const launched = yield* launchRun(options, model.url)
    const page = yield* attach(launched, options)
    const diagnostics = yield* promise("diagnostics", () => hostDiagnostics(page))
    const profile = Option.match(Schema.decodeUnknownOption(Diagnostics)(diagnostics), {
      onNone: () => "unknown",
      onSome: (decoded) => slug(decoded.profile),
    })
    return { model, launched, page, profile }
  })

/** Attaches an image to the running test, when there is one. */
const attachToReport = async (name: string, path: string) => {
  try {
    await test.info().attach(name, { path, contentType: "image/png" })
  } catch {
    // Outside a test (startDesktop used from a script): the file is enough.
  }
}

const surfaceRun = (acquired: Effect.Success<ReturnType<typeof acquire>>): DesktopRun => {
  const { model, launched, page, profile } = acquired
  const outputs = outputDir + "/" + platformName() + "-" + profile
  let frozen = false
  const surface = (target: SurfaceTarget) => page.locator(surfaceSelector(target))
  const freeze = async () => {
    if (frozen) return
    await freezePage(page)
    frozen = true
  }
  return {
    page,
    model,
    run: launched.run,
    port: launched.port,
    profileDir: launched.profileDir,
    profile,
    surface,
    freeze,
    snapshot: (name) => [profile, name],
    capture: async (target, name) => {
      await freeze()
      const first = surface(target).first()
      await first.waitFor({ state: "visible" })
      const body = new Uint8Array(
        await first.screenshot({ animations: "disabled", caret: "hide", scale: "css" }),
      )
      const file = outputs + "/" + slug(name) + ".png"
      await Bun.write(file, body)
      await attachToReport(name, file)
      return file
    },
    diagnostics: () => hostDiagnostics(page),
  }
}

/**
 * Starts a scripted model, launches a disposable copy through the patcher and attaches
 * Playwright to it. `stop` releases everything in reverse order and stops this run only.
 */
export const startDesktop = async (options: DesktopOptions = {}): Promise<DesktopSession> => {
  const scope = Scope.makeUnsafe()
  const close = () =>
    // Boundary between the Promise API of the scenarios and the scoped resources.
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Effect.runPromise(Scope.close(scope, Exit.void).pipe(Effect.provide(BunServices.layer)))
  try {
    const acquired = await Effect.runPromise(
      // oxlint-disable-next-line effecttsgo/strict-effect-provide
      Scope.provide(acquire(options), scope).pipe(Effect.provide(BunServices.layer)),
    )
    return { ...surfaceRun(acquired), stop: close }
  } catch (error) {
    await close()
    throw error
  }
}
