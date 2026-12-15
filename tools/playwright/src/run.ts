import {
  type ModelReply,
  type ModelRequest,
  reply,
  type ScriptedModel,
  startScriptedModel,
} from "@chatgpt-mod/scripted-model"
import { BunServices } from "@effect/platform-bun"
import type { Locator, Page } from "@playwright/test"
import { Cause, Effect, Exit, Layer, Option, Schema, Scope } from "effect"

import { attach, attachToReport, promise } from "./attach.ts"
import { freezePage, hostDiagnostics } from "./host.ts"
import { launchRun, startNotStoppedError, warnOnboarding } from "./launch.ts"
import { type LaunchOutput, type Patcher, PatcherLive } from "./patcher.ts"
import { outputDir, platformName, slug } from "./platform.ts"
import { surfaceSelector, type SurfaceTarget } from "./surface.ts"

export interface DesktopOptions {
  /** Rules of the scripted model. Default: a short fixed text for every request. */
  readonly respond?: (request: ModelRequest) => ModelReply | Promise<ModelReply>
  /**
   * Extra regular files for the disposable Codex home. config.toml and auth.json belong to the
   * scripted model and are refused. A .codex-global-state.json replaces the onboarding state.
   */
  readonly seed?: Readonly<Record<string, string>>
  readonly theme?: "dark" | "light"
  readonly viewport?: { readonly width: number; readonly height: number }
  /** Also load the example plugins. */
  readonly examples?: boolean
  /** Show the first-run questionnaire instead of skipping it. Default: false. */
  readonly onboarding?: boolean
  /**
   * Name of this run in tools/playwright/.output/: traces/<name>.zip and captures/<name>/.
   * useDesktop gives the path of the test file. Default: the run id.
   */
  readonly name?: string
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
  /**
   * Releases the run. Rejects when its stop --run failed, once the other resources are released,
   * with an error that names the run and how to stop it.
   */
  readonly stop: () => Promise<void>
}

const defaultReply = () => reply.text("Réponse scriptée.")

const Diagnostics = Schema.Struct({
  appVersion: Schema.String,
  profile: Schema.String,
  exact: Schema.Boolean,
})

const acquire = (options: DesktopOptions, control: StartControl) =>
  Effect.gen(function* () {
    const outputs = control.outputs ?? outputDir
    const model = yield* Effect.acquireRelease(
      Effect.sync(() => startScriptedModel(options.respond ?? defaultReply)),
      (server) => Effect.promise(() => server.close()),
    )
    const nameOf = (launched: LaunchOutput) => options.name ?? launched.run
    const launched = yield* launchRun(options, model.url, {
      onLaunch: control.onLaunch,
      logs: (run) => outputs + "/logs/" + slug(nameOf(run)),
    })
    const name = nameOf(launched)
    const page = yield* attach(launched, {
      theme: options.theme,
      viewport: options.viewport,
      title: name,
      traceFile: outputs + "/traces/" + slug(name) + ".zip",
    })
    const diagnostics = yield* promise("diagnostics", () => hostDiagnostics(page))
    const build = Schema.decodeUnknownOption(Diagnostics)(diagnostics)
    yield* warnOnboarding(Option.getOrUndefined(build), options)
    const profile = Option.match(build, {
      onNone: () => "unknown",
      onSome: (decoded) => slug(decoded.profile),
    })
    return { model, launched, page, profile, name, outputs }
  })

const surfaceRun = (acquired: Effect.Success<ReturnType<typeof acquire>>): DesktopRun => {
  const { model, launched, page, profile } = acquired
  const captures =
    acquired.outputs + "/captures/" + slug(acquired.name) + "/" + platformName() + "-" + profile
  const surface = (target: SurfaceTarget) => page.locator(surfaceSelector(target))
  const freeze = () => freezePage(page)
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
      const file = captures + "/" + slug(name) + ".png"
      await Bun.write(file, body)
      await attachToReport(name, file, "image/png")
      return file
    },
    diagnostics: () => hostDiagnostics(page),
  }
}

/** How a start is driven, by useDesktop and by the harness tests. */
export interface StartControl {
  /**
   * Aborting interrupts the start and releases what it acquired. A launch in progress first
   * finishes, then its run is stopped. useDesktop aborts it at the end of the test file.
   */
  readonly signal?: AbortSignal
  /** Called as soon as the patcher reports the launch, before Playwright attaches. */
  readonly onLaunch?: (launched: LaunchOutput) => void
  /** The patcher. Default: the CLI of the repository. */
  readonly patcher?: Layer.Layer<Patcher>
  /** Root of the outputs (traces, captures, logs). Default: tools/playwright/.output. */
  readonly outputs?: string
}

export const openDesktop = async (
  options: DesktopOptions,
  control: StartControl = {},
): Promise<DesktopSession> => {
  const scope = Scope.makeUnsafe()
  const services = Layer.merge(control.patcher ?? PatcherLive, BunServices.layer)
  const close = () =>
    // Boundary between the Promise API of the scenarios and the scoped resources.
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Effect.runPromise(Scope.close(scope, Exit.void).pipe(Effect.provide(services)))
  const started = await Effect.runPromiseExit(
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Scope.provide(acquire(options, control), scope).pipe(Effect.provide(services)),
    { signal: control.signal },
  )
  if (Exit.isSuccess(started)) return { ...surfaceRun(started.value), stop: close }
  // The cause tells an interrupted start from a failed one, which the squashed error does not.
  await close().catch((notStopped: unknown) => {
    throw startNotStoppedError(notStopped, started.cause)
  })
  throw Cause.squash(started.cause)
}

/**
 * Starts a scripted model, launches a disposable copy through the patcher and attaches
 * Playwright to it. `stop` releases everything in reverse order and stops this run only. A start
 * that fails, or a `stop`, rejects when the run did not stop, once everything else is released.
 */
export const startDesktop = (options: DesktopOptions = {}): Promise<DesktopSession> =>
  openDesktop(options)
