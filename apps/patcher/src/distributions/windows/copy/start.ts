import {
  CONFIG_ENV,
  EXAMPLES_ENV,
  LOADER_ENV,
  LOADER_FILE,
  OFFICIAL_APP_ENV,
  PLUGINS_ENV,
} from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Option, Path } from "effect"

import { checkDirectory, fileType, UnsafePathError } from "../../../filesystem/paths.ts"
import { Layout } from "../../../layout.ts"
import { type InstallManifest, readManifest } from "../manifest.ts"
import { AppProcesses } from "../processes.ts"
import { repairCodexConfigQuietly } from "../shared-config.ts"
import { StoreApp } from "../store.ts"
import { install } from "./install.ts"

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

/** Scope install/doctor/stop repairs to the same Codex home as the dev process. */
export const withWindowsProfile =
  (dev: boolean) =>
  <A, E, R>(task: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      if (!dev) return yield* task
      const path = yield* Path.Path
      const { root } = yield* Layout
      const home = path.join(root, "dev")
      const codex = path.join(home, ".codex")
      const profileDir = path.join(home, "profile")
      const codexConfigFile = path.join(codex, "config.toml")
      for (const dir of [codex, profileDir]) yield* checkDirectory(dir)
      for (const file of [codexConfigFile, path.join(home, "config.json")]) {
        const type = yield* fileType(file)
        if (type !== undefined && type !== "File")
          return yield* new UnsafePathError({ reason: "file", message: "Unsafe development path" })
      }
      return yield* task.pipe(
        Effect.updateService(Layout, (layout) => ({
          ...layout,
          profileDir,
          codexConfigFile,
        })),
      )
    })

export interface StartOptions {
  readonly debugPort: Option.Option<number>
  /** Load the loader and plugins straight from this repository's dist/ (for `bun run dev`). */
  readonly dev: boolean
  readonly examples?: boolean | undefined
}

/**
 * Starts the installed copy with its own profile (never the official app). The copy is told
 * where the official app lives so that its loader keeps ~/.codex/config.toml pointing there.
 */
export const startCopy = (manifest: InstallManifest, options: StartOptions) =>
  Effect.gen(function* () {
    const layout = yield* Layout
    const path = yield* Path.Path
    const home = path.join(layout.root, "dev")
    const codex = path.join(home, ".codex")
    if (options.dev) {
      const fs = yield* FileSystem.FileSystem
      for (const subdir of [
        codex,
        layout.profileDir,
        path.join(home, "Local"),
        path.join(home, "Roaming"),
        path.join(home, "Temp"),
      ]) {
        yield* checkDirectory(subdir)
        yield* fs.makeDirectory(subdir, { recursive: true })
      }
    } else yield* repairCodexConfigQuietly
    const exe = path.join(manifest.appDir, "ChatGPT.exe")
    const args = [
      `--user-data-dir=${layout.profileDir}`,
      ...Option.match(options.debugPort, {
        onNone: () => [],
        onSome: (port) => [`--remote-debugging-port=${port}`],
      }),
    ]
    const env: Record<string, string> = {
      [EXAMPLES_ENV]: options.examples === true ? "1" : "0",
      [OFFICIAL_APP_ENV]: path.join(manifest.storeLocation, "app"),
      ...(options.dev
        ? {
            HOME: home,
            USERPROFILE: home,
            LOCALAPPDATA: path.join(home, "Local"),
            APPDATA: path.join(home, "Roaming"),
            TEMP: path.join(home, "Temp"),
            TMP: path.join(home, "Temp"),
            CODEX_HOME: codex,
            CODEX_SQLITE_HOME: codex,
            CODEX_ELECTRON_USER_DATA_PATH: layout.profileDir,
            [CONFIG_ENV]: path.join(home, "config.json"),
            [LOADER_ENV]: path.join(layout.distLoaderDir, LOADER_FILE),
            [PLUGINS_ENV]: layout.distPluginsDir,
          }
        : {}),
    }
    yield* (yield* AppProcesses).start(exe, args, env)
    return { exe, args, env }
  })
