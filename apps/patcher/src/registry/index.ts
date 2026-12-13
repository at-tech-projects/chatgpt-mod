import {
  CONFIG_ENV,
  LOADER_FILE,
  ModConfig,
  PLUGIN_MANIFEST_FILE,
  PLUGIN_RENDERER_FILE,
  PluginManifest,
  RENDERER_HOST_FILE,
} from "@chatgpt-mod/protocol"
import { Config, Console, Effect, FileSystem, Path, Schema } from "effect"
import { Argument, Command } from "effect/cli"

import { BuildMissingError } from "../errors.ts"
import { fileType } from "../filesystem/paths.ts"
import { Layout } from "../layout.ts"
import { type BundleFiles, bundledPlugins, resolveBundle } from "./catalog.ts"
import { checkDirectory, readFile, refused } from "./files.ts"

/** Check the local distribution before the patcher writes anything. */
export const installationBuild = Effect.gen(function* () {
  const layout = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  for (const file of [LOADER_FILE, RENDERER_HOST_FILE]) {
    const source = path.join(layout.distLoaderDir, file)
    if (!(yield* fs.exists(source))) {
      return yield* new BuildMissingError({
        message: `${source} is missing: run \`bun run build\` first`,
      })
    }
  }
  return { loaderFile: path.join(layout.loaderDir, LOADER_FILE), bundles: yield* bundledPlugins }
})

const isEnabled = (id: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const { roamingDataDir } = yield* Layout
    const file = yield* Config.String(CONFIG_ENV).pipe(
      Config.withDefault(path.join(roamingDataDir, "chatgpt-mod", "config.json")),
    )
    yield* checkDirectory(path.dirname(file))
    if ((yield* fileType(file)) === undefined) return true
    const text = new TextDecoder().decode(yield* readFile(file))
    const config = yield* Schema.decodeEffect(Schema.fromJsonString(ModConfig))(text).pipe(
      Effect.mapError(() => refused("invalid Mods configuration, refusing to assume activation")),
    )
    return config.plugins[id]?.enabled !== false
  })

const matches = (dir: string, bundle: BundleFiles) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    if (bundle.manifest !== undefined) {
      const manifest = yield* readFile(path.join(dir, PLUGIN_MANIFEST_FILE))
      if (!Bun.deepEquals(manifest, bundle.manifest)) return false
    }
    const renderer = yield* readFile(path.join(dir, PLUGIN_RENDERER_FILE))
    return Bun.deepEquals(renderer, bundle.renderer)
  })

// The loader groups by manifest id, even when the folder has a different name.
const claimsId = (dir: string, id: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const type = yield* fileType(dir)
    if (type === "SymbolicLink") return yield* refused("unsafe plugin directory")
    if (type !== "Directory") return false
    const file = path.join(dir, PLUGIN_MANIFEST_FILE)
    if ((yield* fileType(file)) === undefined) return false
    const text = new TextDecoder().decode(yield* readFile(file))
    const manifest = Schema.decodeOption(Schema.fromJsonString(PluginManifest))(text)
    return manifest._tag === "Some" && manifest.value.id === id
  })

type Mode = "seed" | "add"

const alreadyInstalled = (plugins: string, bundle: BundleFiles, mode: Mode) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* checkDirectory(plugins)
    if ((yield* fileType(plugins)) === undefined) return false
    const target = path.join(plugins, bundle.id)
    const type = yield* fileType(target)
    if (mode === "seed" && type !== undefined) return true
    const names = yield* fs.readDirectory(plugins)
    for (const name of names) {
      if (name === bundle.id || !(yield* claimsId(path.join(plugins, name), bundle.id))) continue
      if (mode === "seed") return true
      return yield* refused(`duplicate installed plugin: ${bundle.id}`)
    }
    if (type === undefined) return false
    if (type === "Directory" && names.includes(bundle.id) && (yield* matches(target, bundle))) {
      return true
    }
    return yield* refused(`plugin destination already in use: ${bundle.id}`)
  })

const publish = (plugins: string, bundle: BundleFiles, mode: Mode) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    if (path.dirname(plugins) === plugins) return yield* refused("unsafe plugin root")
    if (yield* alreadyInstalled(plugins, bundle, mode)) return "unchanged"
    yield* fs.makeDirectory(plugins, { recursive: true })
    const stage = yield* fs.makeTempDirectoryScoped({
      directory: path.dirname(plugins),
      prefix: ".codex-mod-",
    })
    if (bundle.manifest !== undefined) {
      yield* fs.writeFile(path.join(stage, PLUGIN_MANIFEST_FILE), bundle.manifest, { flag: "wx" })
    }
    yield* fs.writeFile(path.join(stage, PLUGIN_RENDERER_FILE), bundle.renderer, { flag: "wx" })
    if (!(yield* matches(stage, bundle))) return yield* refused("staged content changed")
    if (yield* alreadyInstalled(plugins, bundle, mode)) return "unchanged"
    yield* fs.rename(stage, path.join(plugins, bundle.id))
    return "installed"
  }).pipe(Effect.scoped)

/** Even a forced application reinstall leaves existing plugin directories and data alone. */
export const seedPlugins = (bundles: ReadonlyArray<BundleFiles>) =>
  Effect.gen(function* () {
    const { pluginsDir } = yield* Layout
    const seeded: Array<string> = []
    for (const bundle of bundles) {
      if ((yield* publish(pluginsDir, bundle, "seed")) === "installed") seeded.push(bundle.id)
    }
    return seeded
  })

export const addPlugin = (id: string) =>
  Effect.gen(function* () {
    const bundle = yield* resolveBundle(id)
    const enabled = yield* isEnabled(id)
    yield* Console.error(
      `${id} ${bundle.version}: trusted local v1 plugin, shared page access, no additional permissions`,
    )
    const status = yield* publish((yield* Layout).pluginsDir, bundle, "add")
    return {
      id,
      version: bundle.version,
      status,
      enabled,
      required: bundle.required,
      effective: enabled ? "next page load" : "after enabling in Mods and reloading",
    }
  })

export const addCommand = Command.make(
  "add",
  { name: Argument.String("plugin_name") },
  ({ name }) =>
    addPlugin(name).pipe(Effect.flatMap((result) => Console.log(JSON.stringify(result, null, 2)))),
).pipe(Command.withDescription("Install a trusted plugin from the local build"))
