import { repairSharedConfig } from "@chatgpt-mod/protocol"
import { Context, Effect, FileSystem, Layer, Option, Path } from "effect"

import { Layout } from "../../layout.ts"
import { AppProcesses } from "./processes.ts"
import { StoreApp } from "./store.ts"

/** Named pipes currently open on this machine (Windows lists them under \\.\pipe\). */
export class LivePipes extends Context.Service<
  LivePipes,
  { readonly list: Effect.Effect<ReadonlyArray<string>> }
>()("@chatgpt-mod/patcher/LivePipes") {}

export const LivePipesLive = Layer.effect(
  LivePipes,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return {
      list: fs.readDirectory("\\\\.\\pipe\\").pipe(Effect.orElseSucceed(() => [])),
    }
  }),
)

export interface ConfigRepairReport {
  readonly file: string
  /** Copy folders the shared config pointed at, now replaced by the official install. */
  readonly replaced: ReadonlyArray<string>
  readonly pipeRestored: boolean
  /** The previous file, kept once next to it when something was replaced. */
  readonly backup: string | null
}

/** Patched copies of this install: the app-<version> folders under the chatgpt-mod root. */
const copyDirs = Effect.gen(function* () {
  const layout = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const names = yield* fs.readDirectory(layout.root).pipe(Effect.orElseSucceed(() => []))
  return names
    .filter((name) => name.startsWith("app-") && !name.endsWith(".partial"))
    .map((name) => path.join(layout.root, name))
})

/**
 * The official app's computer-use pipe, when it can be told apart: no copy runs anywhere and a
 * single codex-computer-use pipe is open, so it belongs to the official app.
 */
const officialPipe = Effect.gen(function* () {
  const processes = yield* (yield* AppProcesses).list.pipe(Effect.orElseSucceed(() => []))
  const copyRuns = processes.some(
    (process) => !process.path.toLowerCase().includes("\\windowsapps\\"),
  )
  const pipes = (yield* (yield* LivePipes).list).filter((name) =>
    name.startsWith("codex-computer-use-"),
  )
  const [only] = pipes
  return copyRuns || pipes.length !== 1 || only === undefined ? undefined : `'\\\\.\\pipe\\${only}'`
})

/**
 * Points ~/.codex/config.toml back at the official app when a patched copy left its paths there
 * (docs/adr/0024). Safe to run at any time: without copy paths the file is left untouched.
 */
export const repairCodexConfig = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = (yield* Layout).codexConfigFile
  const none: ConfigRepairReport = { file, replaced: [], pipeRestored: false, backup: null }
  if (!(yield* fs.exists(file))) return none
  const text = yield* fs.readFileString(file)
  const store = yield* (yield* StoreApp).detect
  const result = repairSharedConfig(text, {
    copyDirs: yield* copyDirs,
    officialAppDir: path.join(store.location, "app"),
    officialPipe: yield* officialPipe,
  })
  if (result.replaced.length === 0) return none
  const backup = `${file}.chatgpt-mod.bak`
  yield* fs.writeFileString(backup, text)
  yield* fs.writeFileString(`${file}.partial`, result.text)
  yield* fs.rename(`${file}.partial`, file)
  yield* Effect.logInfo(`${file} points at the official app again`, result.replaced)
  return { file, replaced: result.replaced, pipeRestored: result.pipeRestored, backup }
})

/** The repair run after stop, install and launch: a failure is reported, never blocking. */
export const repairCodexConfigQuietly = repairCodexConfig.pipe(
  Effect.asSome,
  Effect.catchCause((cause) =>
    Effect.logWarning("could not check ~/.codex/config.toml", cause).pipe(
      Effect.as(Option.none<ConfigRepairReport>()),
    ),
  ),
)
