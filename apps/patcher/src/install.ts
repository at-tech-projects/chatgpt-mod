import { LOADER_FILE, RENDERER_HOST_FILE } from "@chatgpt-mod/protocol"
import { DateTime, Effect, FileSystem, Path } from "effect"

import { renderBootstrap } from "./bootstrap.ts"
import { AppRunningError, BuildMissingError } from "./errors.ts"
import { Layout } from "./layout.ts"
import { type InstallManifest, writeManifest } from "./manifest.ts"
import { patchApp } from "./patch-app.ts"
import { AppProcesses, processesUnder } from "./processes.ts"
import { repairCodexConfigQuietly } from "./shared-config.ts"
import { StoreApp } from "./store.ts"

/** Refuses to touch the patched copy while one of its processes is running. */
export const ensureStopped = Effect.gen(function* () {
  const layout = yield* Layout
  const running = processesUnder(layout.root, yield* (yield* AppProcesses).list)
  if (running.length > 0) {
    return yield* new AppRunningError({
      pids: running.map((process) => process.id),
      message: "the patched copy is running: run `chatgpt-mod stop` first",
    })
  }
})

const ensureBuild = Effect.gen(function* () {
  const layout = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  for (const file of [LOADER_FILE, RENDERER_HOST_FILE]) {
    if (!(yield* fs.exists(path.join(layout.distLoaderDir, file)))) {
      return yield* new BuildMissingError({
        message: `${path.join(layout.distLoaderDir, file)} is missing: run \`bun run build\` first`,
      })
    }
  }
})

/** Copies the Store app folder once per version; the copy is renamed into place when complete. */
const copyApp = (source: string, target: string, force: boolean) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const exists = yield* fs.exists(target)
    if (exists && !force) return
    yield* Effect.logInfo(`copying ${source} to ${target}`)
    if (exists) return yield* fs.copy(source, target, { overwrite: true })
    const partial = `${target}.partial`
    yield* fs.copy(source, partial, { overwrite: true })
    yield* fs.rename(partial, target)
  })

/** Copies built plugins into the user's plugin directory (other plugins are left alone). */
const seedPlugins = Effect.gen(function* () {
  const layout = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!(yield* fs.exists(layout.distPluginsDir))) return []
  const names = yield* fs.readDirectory(layout.distPluginsDir)
  yield* fs.makeDirectory(layout.pluginsDir, { recursive: true })
  for (const name of names) {
    yield* fs.copy(path.join(layout.distPluginsDir, name), path.join(layout.pluginsDir, name), {
      overwrite: true,
    })
  }
  return names
})

/**
 * Creates or refreshes the patched copy for the installed Store version: copy the app folder,
 * install the loader, patch app.asar + ChatGPT.exe from the pristine Store files, seed plugins
 * and write install.json. Never writes under WindowsApps.
 */
export const install = (options: { readonly force: boolean }) =>
  Effect.gen(function* () {
    const layout = yield* Layout
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const store = yield* (yield* StoreApp).detect
    yield* ensureStopped
    yield* ensureBuild
    const sourceDir = path.join(store.location, "app")
    const appDir = layout.appDir(store.version)
    yield* copyApp(sourceDir, appDir, options.force)
    yield* fs.makeDirectory(layout.loaderDir, { recursive: true })
    yield* fs.copy(layout.distLoaderDir, layout.loaderDir, { overwrite: true })
    const loaderFile = path.join(layout.loaderDir, LOADER_FILE)
    const patched = yield* patchApp(sourceDir, appDir, renderBootstrap(loaderFile))
    const manifest: InstallManifest = {
      schemaVersion: 1,
      storeVersion: store.version,
      storeLocation: store.location,
      appDir,
      entry: patched.entry,
      originalHeaderHash: patched.originalHeaderHash,
      patchedHeaderHash: patched.patchedHeaderHash,
      loaderFile,
      plugins: yield* seedPlugins,
      installedAt: DateTime.formatIso(yield* DateTime.now),
    }
    yield* writeManifest(layout.manifestFile, manifest)
    // A previous copy (older Store version) may still be named in ~/.codex/config.toml.
    yield* repairCodexConfigQuietly
    yield* Effect.logInfo(`patched copy ready in ${appDir}`)
    return manifest
  })
