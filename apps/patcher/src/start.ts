import { LOADER_ENV, LOADER_FILE, OFFICIAL_APP_ENV, PLUGINS_ENV } from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Option, Path } from "effect"

import { install } from "./install.ts"
import { Layout } from "./layout.ts"
import { type InstallManifest, readManifest } from "./manifest.ts"
import { AppProcesses } from "./processes.ts"
import { repairCodexConfigQuietly } from "./shared-config.ts"
import { StoreApp } from "./store.ts"

/**
 * Install manifest for the current Store version, repatching first when the Store updated;
 * `installed` tells whether this call created the copy (a new Codex build).
 */
export const currentInstall = Effect.gen(function* () {
  const layout = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const store = yield* (yield* StoreApp).detect
  const manifest = yield* readManifest(layout.manifestFile)
  if (
    Option.isSome(manifest) &&
    manifest.value.storeVersion === store.version &&
    (yield* fs.exists(manifest.value.appDir))
  ) {
    return { manifest: manifest.value, installed: false }
  }
  yield* Effect.logInfo(`Codex ${store.version} has no patched copy yet: installing`)
  return { manifest: yield* install({ force: false }), installed: true }
})

export interface StartOptions {
  readonly debugPort: Option.Option<number>
  /** Load the loader and plugins straight from this repository's dist/ (for `bun run dev`). */
  readonly dev: boolean
}

/**
 * Starts the installed copy with its own profile (never the official app). The copy is told
 * where the official app lives so that its loader keeps ~/.codex/config.toml pointing there.
 */
export const startCopy = (manifest: InstallManifest, options: StartOptions) =>
  Effect.gen(function* () {
    const layout = yield* Layout
    const path = yield* Path.Path
    yield* repairCodexConfigQuietly
    const exe = path.join(manifest.appDir, "ChatGPT.exe")
    const args = [
      `--user-data-dir=${layout.profileDir}`,
      ...Option.match(options.debugPort, {
        onNone: () => [],
        onSome: (port) => [`--remote-debugging-port=${port}`],
      }),
    ]
    const env: Record<string, string> = {
      [OFFICIAL_APP_ENV]: path.join(manifest.storeLocation, "app"),
      ...(options.dev
        ? {
            [LOADER_ENV]: path.join(layout.distLoaderDir, LOADER_FILE),
            [PLUGINS_ENV]: layout.distPluginsDir,
          }
        : {}),
    }
    yield* (yield* AppProcesses).start(exe, args, env)
    return { exe, args, env }
  })
