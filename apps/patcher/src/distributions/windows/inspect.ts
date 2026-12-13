import { Effect, FileSystem, Option } from "effect"

import { ProcessError } from "../../errors.ts"
import { Layout } from "../../layout.ts"
import { assertOutsideOfficial, isOfficialPath } from "./guard.ts"
import { readManifest } from "./manifest.ts"
import { AppProcesses, processesUnder } from "./processes.ts"
import { repairCodexConfigQuietly } from "./shared-config.ts"
import { StoreApp } from "./store.ts"

/** Store version, installed copy, running copies and installed plugins. */
export const status = Effect.gen(function* () {
  const layout = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const store = yield* (yield* StoreApp).detect.pipe(Effect.option)
  const manifest = yield* readManifest(layout.manifestFile)
  const running = processesUnder(layout.root, yield* (yield* AppProcesses).list)
  const plugins = yield* fs.readDirectory(layout.pluginsDir).pipe(Effect.orElseSucceed(() => []))
  return {
    store: Option.getOrNull(store),
    installed: Option.getOrNull(manifest),
    upToDate:
      Option.isSome(store) &&
      Option.isSome(manifest) &&
      store.value.version === manifest.value.storeVersion,
    running: running.map((process) => process.id),
    pluginsDir: layout.pluginsDir,
    plugins,
  }
})

/**
 * Stops the patched copies only: processes whose executable is under the chatgpt-mod root.
 * ~/.codex/config.toml is then given back to the official app if a copy left its paths there.
 */
export const stop = Effect.gen(function* () {
  const layout = yield* Layout
  const processes = yield* AppProcesses
  yield* assertOutsideOfficial([layout.root]).pipe(
    Effect.mapError(
      () => new ProcessError({ message: "refusing to stop processes under WindowsApps" }),
    ),
  )
  const store = yield* (yield* StoreApp).detect.pipe(Effect.option)
  const official = (path: string) =>
    isOfficialPath(path, Option.isSome(store) ? store.value.location : undefined)
  const running = processesUnder(layout.root, yield* processes.list).filter(
    (process) => !official(process.path),
  )
  // Re-read executable paths right before stopping so a reused PID is never targeted.
  const current = new Map((yield* processes.list).map((process) => [process.id, process.path]))
  const targets = running.filter((process) => current.get(process.id) === process.path)
  yield* processes.stop(targets.map((process) => process.id))
  // Let the stopped copies close their pipes before telling which one is the official app's.
  if (targets.length > 0) yield* Effect.sleep("500 millis")
  yield* repairCodexConfigQuietly
  return targets.map((process) => process.id)
})
