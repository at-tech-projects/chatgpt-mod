// Effect's FileSystem removes a directory only recursively. rmdir removes an empty one and nothing
// else, as AGENTS.md requires.
// oxlint-disable-next-line import/no-nodejs-modules
import { rmdir } from "node:fs/promises"

import { codexHomeSeed } from "@chatgpt-mod/scripted-model"
import { Cause, Effect, FileSystem, Path } from "effect"

import { annotate, attachToReport } from "./attach.ts"
import { DesktopError } from "./errors.ts"
import {
  type HostBuild,
  type OnboardingRequest,
  onboardingFiles,
  onboardingWarning,
} from "./onboarding.ts"
import { type LaunchOutput, Patcher } from "./patcher.ts"

const freePort = Effect.sync(() => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null) })
  const port = server.port ?? 0
  void server.stop(true)
  return port
})

const plainName = (name: string) =>
  name !== "" && name !== "." && name !== ".." && !/[\\/]/u.test(name)

/** A disposable seed folder: removed file by file, then the folder (no recursive removal). */
const seedFolder = (files: Readonly<Record<string, string>>) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      // Checked before the folder exists, so that a refused name leaves nothing behind.
      const refused = Object.keys(files).find((name) => !plainName(name))
      if (refused !== undefined)
        return yield* new DesktopError({ message: "seed files must be plain names: " + refused })
      // The patcher refuses links in the path: macOS /var points to /private/var.
      const dir = yield* fs.realPath(
        yield* fs.makeTempDirectory({ prefix: "chatgpt-mod-desktop-seed-" }),
      )
      for (const [name, text] of Object.entries(files))
        yield* fs.writeFileString(path.join(dir, name), text, { mode: 0o600 })
      return dir
    }),
    (dir) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        for (const name of Object.keys(files)) yield* fs.remove(path.join(dir, name))
        // rmdir refuses a folder that gained an entry: it is kept, and the warning names it.
        yield* Effect.tryPromise({
          try: () => rmdir(dir),
          catch: (error) => new DesktopError({ message: String(error) }),
        })
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning("seed folder kept: " + dir + " (" + error.message + ")"),
        ),
      ),
  )

/**
 * Logs the run of a launch and hands it to `onLaunch`. Never fails, so that the stop of the run
 * is always registered.
 */
const announce = (launched: LaunchOutput, onLaunch?: (launched: LaunchOutput) => void) =>
  Effect.logInfo("desktop run " + launched.run + " launched, log " + launched.log).pipe(
    Effect.andThen(Effect.try(() => onLaunch?.(launched))),
    Effect.catch((error) => Effect.logWarning("onLaunch failed: " + String(error))),
  )

/**
 * Copies the two logs of a launch into `dir` and attaches them to the report. stop --run
 * deletes the run folder, which holds the loader log: this runs first.
 */
const keepLogs = (launched: LaunchOutput, dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(dir, { recursive: true })
    const logs = [
      ["launch.log", launched.log],
      ["loader.log", launched.loaderLog],
    ] as const
    for (const [name, source] of logs) {
      const copy = path.join(dir, name)
      yield* fs.copyFile(source, copy).pipe(
        Effect.andThen(Effect.promise(() => attachToReport(name, copy, "text/plain"))),
        Effect.catch((error) => Effect.logWarning(name + " not kept: " + error.message)),
      )
    }
  }).pipe(Effect.catch((error) => Effect.logWarning("logs not kept: " + error.message)))

export interface LaunchControl {
  /** Called once the patcher reports the launch. */
  readonly onLaunch?: ((launched: LaunchOutput) => void) | undefined
  /** Folder that receives the logs of the run before it is stopped. */
  readonly logs: (launched: LaunchOutput) => string
}

/** The failure of a run whose stop --run failed: its copy may still be open with its debug port. */
const notStoppedError = (run: string, error: DesktopError) =>
  new DesktopError({
    message:
      "desktop run " +
      run +
      " not stopped, its copy may still be open with its debug port. If bun run codex-mod status" +
      " still lists it, stop it with bun run codex-mod stop --run " +
      run +
      ".\n" +
      error.message,
  })

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The failure of a start whose run then did not stop. The run left open comes first, as it needs
 * action, then how the start ended: its failure, or its interruption by the signal that useDesktop
 * aborts at the end of the test file.
 */
export const startNotStoppedError = (notStopped: unknown, start: Cause.Cause<unknown>) =>
  new DesktopError({
    message:
      messageOf(notStopped) +
      "\n" +
      (Cause.hasInterruptsOnly(start)
        ? "The start had been interrupted first, at the end of the test file."
        : "The start had failed first: " + messageOf(Cause.squash(start))),
  })

/**
 * Launches a disposable copy whose Codex home routes the model to `url`, and stops this run
 * only when the scope closes, after keeping its logs. A launch in progress is not interrupted:
 * once the patcher reports it, the run is announced, then stopped with the scope, even if the
 * start was cancelled meanwhile. When the stop fails, the other releases of the scope still run,
 * then its close fails with notStoppedError.
 */
export const launchRun = (
  options: {
    readonly seed?: Readonly<Record<string, string>> | undefined
    readonly examples?: boolean | undefined
    readonly onboarding?: boolean | undefined
  },
  url: string,
  control: LaunchControl,
) =>
  Effect.gen(function* () {
    const patcher = yield* Patcher
    // The newest family's state, whatever the build: its version is known only once it runs.
    const onboarded = onboardingFiles(options)
    // A seed file may replace the onboarding state, never the files of the scripted model.
    const model = codexHomeSeed(url)
    const replaced = Object.keys(options.seed ?? {}).find((name) => Object.hasOwn(model, name))
    if (replaced !== undefined)
      return yield* new DesktopError({
        message: "seed files may not replace " + replaced + ", written for the scripted model",
      })
    const seed = yield* seedFolder({ ...onboarded, ...options.seed, ...model })
    const port = yield* freePort
    // The acquisition cannot be interrupted, and nothing in it fails after the launch.
    return yield* Effect.acquireRelease(
      patcher
        .launch({ port, seed, examples: options.examples === true })
        .pipe(Effect.tap((launched) => announce(launched, control.onLaunch))),
      (launched) =>
        keepLogs(launched, control.logs(launched)).pipe(
          Effect.andThen(patcher.stop(launched.run)),
          // A release may only die. The scope still runs its other releases, then fails with it.
          Effect.catch((error) => Effect.die(notStoppedError(launched.run, error))),
        ),
    )
  })

/**
 * Once the copy runs, warns when its build is not the one whose onboarding state launchRun seeded:
 * logged, and shown on the tests of the running file when there is one.
 */
export const warnOnboarding = (build: HostBuild | undefined, request: OnboardingRequest) => {
  const warning = onboardingWarning(build, request)
  if (warning === undefined) return Effect.void
  return Effect.logWarning(warning).pipe(
    Effect.andThen(
      Effect.sync(() => {
        annotate("onboarding", warning)
      }),
    ),
  )
}
