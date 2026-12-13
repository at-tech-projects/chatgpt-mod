import { PLUGINS_ENV } from "@chatgpt-mod/protocol"
import { Config, Effect, Layer, Path } from "effect"

import { Layout, repositoryDist } from "../../layout.ts"

export const WindowsLayoutLive = Layer.effect(
  Layout,
  Effect.gen(function* () {
    const path = yield* Path.Path
    const localAppData = yield* Config.String("LOCALAPPDATA")
    const appData = yield* Config.String("APPDATA")
    const profile = yield* Config.String("USERPROFILE").pipe(Config.withDefault(""))
    const codexHome = yield* Config.String("CODEX_HOME").pipe(
      Config.withDefault(path.join(profile, ".codex")),
    )
    const root = yield* Config.String("CHATGPT_MOD_HOME").pipe(
      Config.withDefault(path.join(localAppData, "chatgpt-mod")),
    )
    const pluginsDir = yield* Config.String(PLUGINS_ENV).pipe(
      Config.withDefault(path.join(appData, "chatgpt-mod", "plugins")),
    )
    const dist = yield* Config.String("CHATGPT_MOD_DIST").pipe(
      Config.withDefault(repositoryDist(path)),
    )
    return {
      root,
      appDir: (storeVersion) => path.join(root, `app-${storeVersion}`),
      profileDir: path.join(root, "profile"),
      loaderDir: path.join(root, "loader"),
      manifestFile: path.join(root, "install.json"),
      reportsDir: path.join(root, "reports"),
      codexConfigFile: path.join(codexHome, "config.toml"),
      localDataDir: localAppData,
      roamingDataDir: appData,
      pluginsDir,
      distLoaderDir: path.join(dist, "loader"),
      distPluginsDir: path.join(dist, "plugins"),
    }
  }),
)
