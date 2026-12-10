import { dirname, join } from "node:path"

import { CONFIG_ENV, PLUGINS_ENV, RENDERER_HOST_FILE } from "@chatgpt-mod/protocol"
import { Config, Effect } from "effect"

export interface LoaderSettings {
  readonly appVersion: string
  readonly hostFile: string
  readonly pluginsDir: string
  readonly configFile: string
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
    return {
      appVersion,
      hostFile: join(dirname(loaderFile), RENDERER_HOST_FILE),
      pluginsDir,
      configFile,
    } satisfies LoaderSettings
  }).pipe(Effect.orDie)
