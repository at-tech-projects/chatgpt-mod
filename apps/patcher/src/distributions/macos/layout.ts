import { Config, Effect, Layer, Path, Schema } from "effect"

import { renderBootstrap, withBootstrap } from "../../archive/bootstrap.ts"
import { checkDirectory } from "../../filesystem/paths.ts"
import { sha256Hex } from "../../hash.ts"
import { Layout, repositoryDist } from "../../layout.ts"

export class MacCopyError extends Schema.TaggedError<
  MacCopyError,
  { readonly brand: unique symbol }
>()("MacCopyError", { message: Schema.String }) {}

/**
 * A disposable launch whose start was not confirmed. Its copy may still run. `run` names its
 * folder and `loaderLog` the loader log kept inside it.
 */
export class UnconfirmedRunError extends Schema.TaggedError<
  UnconfirmedRunError,
  { readonly brand: unique symbol }
>()("UnconfirmedRunError", {
  message: Schema.String,
  run: Schema.String,
  loaderLog: Schema.String,
}) {}

export const macId = "local.chatgpt-mod.desktop"
export const bundleName = "ChatGPT Mods.app"

/**
 * Codex starts Sparkle unless this variable is "false". The official updater targets the signed
 * release and cannot update the ad hoc copy. A new build is installed with detect and install.
 */
export const updaterSwitch = "CODEX_SPARKLE_ENABLED"

export const deliveryKey = (
  source: { location: string; version: string; build: string; headerHash: string },
  patchedHeaderHash: string,
) => sha256Hex(new TextEncoder().encode(JSON.stringify([source, patchedHeaderHash, macId])))

export const MacLayoutLive = Layer.effect(
  Layout,
  Effect.gen(function* () {
    const path = yield* Path.Path
    const home = yield* Config.String("HOME")
    if (
      !path.isAbsolute(home) ||
      /\.(?:app|codex)(?:\/|$)/iu.test(home) ||
      path.normalize(home) !== home
    )
      return yield* new MacCopyError({
        message: "Expected an absolute user home outside any app or Codex profile",
      })
    const data = path.join(home, "Library", "Application Support")
    const root = path.join(data, "chatgpt-mod")
    const dist = repositoryDist(path)
    yield* checkDirectory(root)
    return {
      root,
      localDataDir: data,
      roamingDataDir: data,
      appDir: (key: string) => path.join(root, "app-" + key, bundleName),
      profileDir: path.join(root, "user-profile"),
      codexConfigFile: path.join(
        yield* Config.String("CODEX_HOME").pipe(Config.withDefault(path.join(home, ".codex"))),
        "config.toml",
      ),
      loaderDir: path.join(root, "loader"),
      pluginsDir: path.join(root, "plugins"),
      reportsDir: path.join(root, "reports"),
      manifestFile: path.join(root, "install.json"),
      distLoaderDir: path.join(dist, "loader"),
      distPluginsDir: path.join(dist, "plugins"),
    }
  }),
)

// Finder launches omit the mode and profile selected by the CLI.
export const macBootstrap = (root: string, loader: string) => (source: Uint8Array) =>
  withBootstrap(
    source,
    `;(function () {
  const root = ${JSON.stringify(root)}
  const env = process.env
  const dev = env.CHATGPT_MOD_MODE === "development"
  const parts = env.HOME?.split("/") ?? []
  const auto = /^chatgpt-mod-automation-[a-zA-Z0-9_-]+$/.test(parts.at(-2)) && parts.at(-1) === "home"
  const profile = dev ? env.HOME + "/profile" : root + "/user-profile"
  if (dev ? ((!auto && env.HOME !== root + "/home") || env.CFFIXED_USER_HOME !== env.HOME ||
             env.CODEX_HOME !== env.HOME + "/.codex" || env.CODEX_SQLITE_HOME !== env.CODEX_HOME)
          : (env.CHATGPT_MOD_MODE !== "production" || env.HOME + "/Library/Application Support/chatgpt-mod" !== root ||
             env.CFFIXED_USER_HOME || !env.CODEX_HOME)) process.exit(1)
  if (env.CODEX_ELECTRON_USER_DATA_PATH !== profile ||
      !process.argv.includes("--user-data-dir=" + profile)) process.exit(1)
  env[${JSON.stringify(updaterSwitch)}] = "false"
  const { app } = require("electron")
  app.setPath("userData", profile)
  app.setAsDefaultProtocolClient = () => false
  app.removeAsDefaultProtocolClient = () => false
})()
${renderBootstrap(loader)}`,
  )
