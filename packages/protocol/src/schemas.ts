import { Effect, Schema } from "effect"

export const PluginId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u))

/** plugin.json, written by the build next to each plugin bundle. */
export const PluginManifest = Schema.Struct({
  id: PluginId,
  name: Schema.String,
  version: Schema.String,
  protocol: Schema.Int,
})
export type PluginManifest = typeof PluginManifest.Type

const PluginEntry = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  config: Schema.optionalKey(Schema.Unknown),
  /** Values written by useSetting, by setting key (docs/adr/0013). */
  settings: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
})

/** User configuration file (config.json): per-plugin activation, configuration and settings. */
export const ModConfig = Schema.Struct({
  /** Main-process allowlist only. Never send repository roots in HostBoot. */
  worktreeProjects: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  plugins: Schema.Record(Schema.String, PluginEntry).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({})),
  ),
})
export type ModConfig = typeof ModConfig.Type

/** Persisted settings handed to the renderer: plugin id → setting key → JSON text. */
const SettingsSnapshot = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String))

/** Payload sent by the main-process loader to the renderer host before plugin bundles run. */
export const HostBoot = Schema.Struct({
  protocol: Schema.Int,
  /** Codex version (app.getVersion()), used by the core to pick its build profile. */
  appVersion: Schema.String,
  configs: Schema.Record(Schema.String, Schema.Unknown),
  settings: SettingsSnapshot.pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
})
export type HostBoot = typeof HostBoot.Type

/** Bridge request: persist one setting (json = JSON text, null removes the value); the main
 * process then broadcasts the same payload to every app window (settingsChanged). */
export const SettingsWrite = Schema.Struct({
  plugin: PluginId,
  key: Schema.String.check(Schema.isMinLength(1)),
  json: Schema.NullOr(Schema.String),
})
export type SettingsWrite = typeof SettingsWrite.Type

/** Bridge request: open a window that shows a plugin panel. */
export const WindowOpen = Schema.Struct({
  plugin: PluginId,
  panel: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u)),
  title: Schema.String,
  width: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 320, maximum: 4096 }))),
  height: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 240, maximum: 4096 }))),
})
export type WindowOpen = typeof WindowOpen.Type
