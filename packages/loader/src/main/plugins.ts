import { join } from "node:path"

import {
  ModConfig,
  PLUGIN_MANIFEST_FILE,
  PLUGIN_RENDERER_FILE,
  PluginManifest,
  PROTOCOL_VERSION,
} from "@chatgpt-mod/protocol"
import { Effect, Option, Schema } from "effect"

import { listDirectories, readText } from "./persistence/files.ts"

export interface PluginBundle {
  readonly manifest: PluginManifest
  readonly source: string
}

const EMPTY_CONFIG: ModConfig = { plugins: {} }

/** Reads config.json; a missing or invalid file means "all plugins enabled, no settings". */
export const readModConfig = (file: string) =>
  readText(file).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(ModConfig))),
    Effect.catchTags({
      LoaderFileError: () => Effect.succeed(EMPTY_CONFIG),
      SchemaError: (error) =>
        Effect.logWarning(`[chatgpt-mod] ignoring invalid ${file}: ${error.message}`).pipe(
          Effect.as(EMPTY_CONFIG),
        ),
    }),
  )

const readBundle = (dir: string, excluded: readonly string[]) =>
  Effect.gen(function* () {
    const manifest = yield* readText(join(dir, PLUGIN_MANIFEST_FILE)).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(PluginManifest))),
    )
    if (excluded.includes(manifest.id)) return Option.none<PluginBundle>()
    if (manifest.protocol !== PROTOCOL_VERSION) {
      yield* Effect.logWarning(`[chatgpt-mod] ${manifest.id} targets protocol ${manifest.protocol}`)
      return Option.none<PluginBundle>()
    }
    const source = yield* readText(join(dir, PLUGIN_RENDERER_FILE))
    return Option.some<PluginBundle>({ manifest, source })
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning(`[chatgpt-mod] skipping ${dir}: ${error.message}`).pipe(
        Effect.as(Option.none<PluginBundle>()),
      ),
    ),
  )

/** Enabled plugin bundles found in `pluginsDir` (one directory per plugin), sorted by directory. */
export const discoverPlugins = (
  pluginsDir: string,
  config: ModConfig,
  excluded: readonly string[] = [],
) =>
  listDirectories(pluginsDir).pipe(
    Effect.orElseSucceed((): ReadonlyArray<string> => []),
    Effect.flatMap((names) =>
      Effect.forEach(names, (name) => readBundle(join(pluginsDir, name), excluded)),
    ),
    Effect.flatMap((found) =>
      Effect.gen(function* () {
        const bundles = found.flatMap((bundle) => (Option.isSome(bundle) ? [bundle.value] : []))
        const enabled: Array<PluginBundle> = []
        for (const [id, group] of Map.groupBy(bundles, (bundle) => bundle.manifest.id)) {
          if (group.length > 1) {
            yield* Effect.logWarning(`[chatgpt-mod] skipping duplicate plugin id: ${id}`)
          } else if (config.plugins[id]?.enabled !== false) {
            enabled.push(...group)
          }
        }
        return enabled
      }),
    ),
  )
