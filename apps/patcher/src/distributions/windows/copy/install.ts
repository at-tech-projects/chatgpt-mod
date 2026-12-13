import { DateTime, Effect, FileSystem, Path } from "effect"

import { renderBootstrap } from "../../../archive/bootstrap.ts"
import { AppRunningError } from "../../../errors.ts"
import { Layout } from "../../../layout.ts"
import { installationBuild, seedPlugins } from "../../../registry/index.ts"
import { assertOutsideOfficial } from "../guard.ts"
import { type InstallManifest, writeManifest } from "../manifest.ts"
import { AppProcesses, processesUnder } from "../processes.ts"
import { repairCodexConfigQuietly } from "../shared-config.ts"
import { StoreApp } from "../store.ts"
// oxlint-disable-next-line import/max-dependencies -- the install orchestrates every step and the destination guard is one more
import { patchApp } from "./patch-app.ts"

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
    const appDir = layout.appDir(store.version)
    yield* assertOutsideOfficial(
      [layout.root, appDir, layout.loaderDir, layout.manifestFile, layout.profileDir],
      store.location,
    )
    yield* ensureStopped
    const { loaderFile, bundles } = yield* installationBuild
    const sourceDir = path.join(store.location, "app")
    yield* copyApp(sourceDir, appDir, options.force)
    yield* fs.makeDirectory(layout.loaderDir, { recursive: true })
    yield* fs.copy(layout.distLoaderDir, layout.loaderDir, { overwrite: true })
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
      plugins: yield* seedPlugins(bundles),
      installedAt: DateTime.formatIso(yield* DateTime.now),
    }
    yield* writeManifest(layout.manifestFile, manifest)
    // A previous copy (older Store version) may still be named in ~/.codex/config.toml.
    yield* repairCodexConfigQuietly
    yield* Effect.logInfo(`patched copy ready in ${appDir}`)
    return manifest
  })
