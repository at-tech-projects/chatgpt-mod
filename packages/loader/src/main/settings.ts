import { dirname, isAbsolute, join } from "node:path"

import {
  CONFIG_ENV,
  EXAMPLES_ENV,
  LOADER_LOG_ENV,
  PLUGINS_ENV,
  RENDERER_HOST_FILE,
} from "@chatgpt-mod/protocol"
import { Config, Effect } from "effect"

// Compiled from workspaces, including for previously installed v1 manifests.
declare const __CHATGPT_MOD_EXAMPLE_IDS__: readonly string[]

export interface LoaderSettings {
  readonly appVersion: string
  readonly hostFile: string
  readonly pluginsDir: string
  readonly configFile: string
  readonly excludedPlugins?: readonly string[]
}

/**
 * Paths used by the loader; the renderer host bundle always sits next to the loader file.
 * The user directory follows %APPDATA% like the patcher (Electron's appData is only a fallback).
 */
export const resolveSettings = (loaderFile: string, appData: string, appVersion: string) =>
  Effect.gen(function* () {
    const roaming = yield* Config.String("APPDATA").pipe(Config.withDefault(appData))
    const home = join(roaming, "chatgpt-mod")
    const pluginsDir = yield* Config.String(PLUGINS_ENV).pipe(
      Config.withDefault(join(home, "plugins")),
    )
    const configFile = yield* Config.String(CONFIG_ENV).pipe(
      Config.withDefault(join(home, "config.json")),
    )
    const examples = yield* Config.String(EXAMPLES_ENV).pipe(Config.withDefault("0"))
    return {
      excludedPlugins: examples === "1" ? [] : __CHATGPT_MOD_EXAMPLE_IDS__,
      appVersion,
      hostFile: join(dirname(loaderFile), RENDERER_HOST_FILE),
      pluginsDir,
      configFile,
    } satisfies LoaderSettings
  }).pipe(Effect.orDie)

/**
 * File that receives the main-process log. The patcher names one file per launch with
 * LOADER_LOG_ENV. Without it, or with a value that is not an absolute path, the log stays in
 * loader.log next to the loader, shared by every copy that runs this loader.
 */
export const resolveLogFile = (loaderFile: string) =>
  Effect.gen(function* () {
    const named = yield* Config.String(LOADER_LOG_ENV).pipe(Config.withDefault(""))
    return isAbsolute(named) ? named : join(dirname(loaderFile), "loader.log")
  }).pipe(Effect.orDie)
