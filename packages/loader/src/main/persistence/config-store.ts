import type { ModConfig, SettingsWrite } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import { publishConfig, readConfigText } from "./config-write.ts"

const JsonObject = Schema.Record(Schema.String, Schema.Unknown)
type JsonObject = typeof JsonObject.Type

class ConfigFileError extends Schema.TaggedError<
  ConfigFileError,
  { readonly brand: unique symbol }
>()("ConfigFileError", { path: Schema.String, message: Schema.String }) {}

/** Persisted settings as the renderer reads them: plugin id → key → JSON text. */
export const settingsSnapshot = (config: ModConfig) =>
  Object.fromEntries(
    Object.entries(config.plugins).flatMap(([id, entry]) =>
      entry.settings === undefined
        ? []
        : [
            [
              id,
              Object.fromEntries(
                Object.entries(entry.settings).map(([key, value]) => [key, JSON.stringify(value)]),
              ),
            ],
          ],
    ),
  )

const objectAt = (parent: JsonObject, key: string): JsonObject => {
  const value = parent[key]
  return Schema.is(JsonObject)(value) ? value : {}
}

/**
 * Returns the configuration with one setting replaced (json = null removes it). Every other
 * key, including ones unknown to this version, is kept as written by the user.
 */
export const withSetting = (config: JsonObject, write: SettingsWrite): JsonObject => {
  const plugins = objectAt(config, "plugins")
  const entry = objectAt(plugins, write.plugin)
  const { [write.key]: _previous, ...others } = objectAt(entry, "settings")
  const value: unknown = write.json === null ? undefined : JSON.parse(write.json)
  const settings: JsonObject = write.json === null ? others : { ...others, [write.key]: value }
  return { ...config, plugins: { ...plugins, [write.plugin]: { ...entry, settings } } }
}

const decodeConfig = Schema.decodeUnknownEffect(Schema.fromJsonString(JsonObject))

/**
 * Applies a setting write to config.json. A missing file starts empty; an unreadable or invalid
 * file is never overwritten (the user's edits win, the write fails with a diagnostic).
 */
export const writeSetting = (file: string, write: SettingsWrite) =>
  publishConfig(
    file,
    Effect.gen(function* () {
      const before = yield* readConfigText(file)
      const config = yield* decodeConfig(before ?? "{}").pipe(
        Effect.mapError((error) => new ConfigFileError({ path: file, message: error.message })),
      )
      const json = yield* Effect.try({
        try: () => withSetting(config, write),
        catch: (cause) => new ConfigFileError({ path: file, message: String(cause) }),
      })
      return {
        text: `${JSON.stringify(json, null, 2)}\n`,
        unchanged: readConfigText(file).pipe(Effect.map((latest) => latest === before)),
      }
    }),
  )
