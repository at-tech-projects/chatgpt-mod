import { LOADER_ENV, LOADER_FILE, PLUGINS_ENV } from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Option, Path } from "effect"

import { install } from "./install.ts"
import { Layout } from "./layout.ts"
import { readManifest } from "./manifest.ts"
import { AppProcesses } from "./processes.ts"
import { StoreApp } from "./store.ts"

export interface LaunchOptions {
  readonly debugPort: Option.Option<number>
  /** Load the loader and plugins straight from this repository's dist/ (for `bun run dev`). */
  readonly dev: boolean
}

/** Install manifest for the current Store version, repatching first when the Store updated. */
const currentInstall = Effect.gen(function* () {
  const layout = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const store = yield* (yield* StoreApp).detect
  const manifest = yield* readManifest(layout.manifestFile)
  if (
    Option.isSome(manifest) &&
    manifest.value.storeVersion === store.version &&
    (yield* fs.exists(manifest.value.appDir))
  ) {
    return manifest.value
  }
  yield* Effect.logInfo(`Codex ${store.version} has no patched copy yet: installing`)
  return yield* install({ force: false })
})

/** Starts the patched copy with its own profile (never the official app). */
export const launch = (options: LaunchOptions) =>
  Effect.gen(function* () {
    const layout = yield* Layout
    const path = yield* Path.Path
    const manifest = yield* currentInstall
    const exe = path.join(manifest.appDir, "ChatGPT.exe")
    const args = [
      `--user-data-dir=${layout.profileDir}`,
      ...Option.match(options.debugPort, {
        onNone: () => [],
        onSome: (port) => [`--remote-debugging-port=${port}`],
      }),
    ]
    const env: Record<string, string> = options.dev
      ? {
          [LOADER_ENV]: path.join(layout.distLoaderDir, LOADER_FILE),
          [PLUGINS_ENV]: layout.distPluginsDir,
        }
      : {}
    yield* (yield* AppProcesses).start(exe, args, env)
    return { exe, args, env }
  })
