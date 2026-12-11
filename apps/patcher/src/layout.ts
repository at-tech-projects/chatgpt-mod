import { PLUGINS_ENV } from "@chatgpt-mod/protocol"
import { Config, Context, Effect, Layer, Path } from "effect"

/** Where the patcher reads builds and writes installed copies (docs/specs/patcher.md). */
export class Layout extends Context.Service<
  Layout,
  {
    /** %LOCALAPPDATA%/chatgpt-mod: patched copies, loader, profile and install manifest. */
    readonly root: string
    readonly appDir: (storeVersion: string) => string
    readonly profileDir: string
    readonly loaderDir: string
    readonly manifestFile: string
    /** Conformance and fidelity reports, one folder per Codex app version. */
    readonly reportsDir: string
    /** ~/.codex/config.toml (or CODEX_HOME), shared with the official app: see docs/adr/0024. */
    readonly codexConfigFile: string
    /** %LOCALAPPDATA% and %APPDATA%: where test homes chatgpt-mod-<name> live (prune). */
    readonly localDataDir: string
    readonly roamingDataDir: string
    /** %APPDATA%/chatgpt-mod/plugins, read by the loader at every page load. */
    readonly pluginsDir: string
    /** Output of `bun run build` in this repository. */
    readonly distLoaderDir: string
    readonly distPluginsDir: string
  }
>()("@chatgpt-mod/patcher/Layout") {}

export const LayoutLive = Layer.effect(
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
      Config.withDefault(path.resolve(import.meta.dir, "..", "..", "..", "dist")),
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
