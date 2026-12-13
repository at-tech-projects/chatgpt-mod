import { watch } from "node:fs"
import { dirname, join } from "node:path"

import {
  findComputerUsePipe,
  findCopyDirs,
  findOfficialAppDir,
  OFFICIAL_APP_ENV,
  PRIVATE_CODEX_HOME_ENV,
  repairSharedConfig,
} from "@chatgpt-mod/protocol"
import { Config, type Duration, Effect, Option, Schedule, Schema, Semaphore } from "effect"

import { readText, writeTextAtomic } from "./files.ts"

export interface SharedConfigGuardOptions {
  /** Codex home shared with the official app (CODEX_HOME, ~/.codex by default). */
  readonly codexHome: string
  /** App folder of this patched copy (the folder of its ChatGPT.exe). */
  readonly copyAppDir: string
  /** Official app folder given by the patcher at launch, or read from install.json. */
  readonly officialAppDir: Effect.Effect<Option.Option<string>>
  /** Interval of the safety-net check (the watcher reacts at once). */
  readonly every?: Duration.Input
  /** The launcher gave the copy its own Codex home: no file is shared, nothing is watched. */
  readonly privateHome?: boolean
}

/** Last values the official app wrote: what a copy's own values are replaced with. */
interface Official {
  appDir: string | undefined
  pipe: string | undefined
  /** The unknown-official warning was logged since the last repair: the safety net stays quiet. */
  warned: boolean
}

const SETTLE = "100 millis"

const InstallJson = Schema.fromJsonString(Schema.Struct({ storeLocation: Schema.String }))

/** Codex home shared by every install: CODEX_HOME, or ~/.codex like Codex itself. */
export const codexHomeOf = (home: string) =>
  Config.String("CODEX_HOME").pipe(
    Config.withDefault(join(home, ".codex")),
    Effect.orElseSucceed(() => join(home, ".codex")),
  )

/** Whether the patcher declared a Codex home that the official app never reads. */
export const privateCodexHomeOf = Config.String(PRIVATE_CODEX_HOME_ENV).pipe(
  Config.withDefault(""),
  Effect.map((value) => value === "1"),
  Effect.orElseSucceed(() => false),
)

/**
 * The official app folder: given by the patcher when it starts the copy, otherwise read from the
 * install.json written next to the loader folder (a copy started from its desktop shortcut).
 */
export const officialAppDirOf = (loaderFile: string): Effect.Effect<Option.Option<string>> =>
  Effect.gen(function* () {
    const given = yield* Config.String(OFFICIAL_APP_ENV).pipe(Config.withDefault(""))
    if (given !== "") return Option.some(given)
    const install = yield* readText(join(dirname(dirname(loaderFile)), "install.json")).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(InstallJson)),
    )
    return Option.some(join(install.storeLocation, "app"))
  }).pipe(Effect.orElseSucceed(() => Option.none<string>()))

/** Reads twice: Codex may be writing the file, a repair must never start from a partial text. */
const readSettled = (file: string) =>
  Effect.gen(function* () {
    const first = yield* readText(file)
    yield* Effect.sleep(SETTLE)
    const second = yield* readText(file)
    return first === second ? first : undefined
  })

const checkOnce = (options: SharedConfigGuardOptions, file: string, official: Official) =>
  Effect.gen(function* () {
    const text = yield* readSettled(file)
    if (text === undefined) return
    if (findCopyDirs(text, [options.copyAppDir]).length === 0) {
      official.appDir = findOfficialAppDir(text) ?? official.appDir
      official.pipe = findComputerUsePipe(text) ?? official.pipe
      return
    }
    const target = Option.getOrUndefined(yield* options.officialAppDir) ?? official.appDir
    if (target === undefined) {
      if (official.warned) return
      official.warned = true
      return yield* Effect.logWarning(
        "[chatgpt-mod] config.toml points at this copy but the official app is unknown",
      )
    }
    const result = repairSharedConfig(text, {
      copyDirs: [options.copyAppDir],
      officialAppDir: target,
      officialPipe: official.pipe,
    })
    // Compare and swap: a write that happened meanwhile is checked again on its own event.
    if ((yield* readText(file)) !== text) return
    yield* writeTextAtomic(file, result.text)
    official.warned = false
    yield* Effect.logInfo("[chatgpt-mod] config.toml given back to the official app", {
      replaced: result.replaced,
      pipeRestored: result.pipeRestored,
    })
  })

/**
 * Keeps ~/.codex/config.toml pointing at the official app (docs/adr/0024). Codex desktop writes
 * its install paths there at startup and the copy would write its own: the guard rewrites them
 * to the official install as soon as they appear. It never fails and never blocks the app; the
 * watcher and the periodic check stop with the scope.
 */
export const guardSharedConfig = (options: SharedConfigGuardOptions) =>
  Effect.gen(function* () {
    if (options.privateHome === true)
      return yield* Effect.logInfo("[chatgpt-mod] private Codex home: config.toml is not guarded")
    const file = join(options.codexHome, "config.toml")
    const official: Official = { appDir: undefined, pipe: undefined, warned: false }
    const permit = Semaphore.makeUnsafe(1)
    const check = Semaphore.withPermit(permit)(checkOnce(options, file, official)).pipe(
      Effect.catchCause((cause) =>
        Effect.logDebug("[chatgpt-mod] config.toml check skipped", cause),
      ),
    )
    const run = Effect.runForkWith(yield* Effect.context())
    yield* Effect.acquireRelease(
      Effect.try({
        try: () =>
          watch(options.codexHome, (_event, name) => {
            if (name === "config.toml") run(check)
          }),
        catch: String,
      }),
      (watcher) =>
        Effect.sync(() => {
          watcher.close()
        }),
    ).pipe(
      Effect.catch((reason) => Effect.logWarning("[chatgpt-mod] cannot watch config.toml", reason)),
    )
    yield* check
    // Safety net for events the watcher misses (renames by other processes, network drives).
    yield* check.pipe(
      Effect.repeat(Schedule.spaced(options.every ?? "30 seconds")),
      Effect.forkScoped,
    )
  })
