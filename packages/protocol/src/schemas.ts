import { Effect, Schema } from "effect"

const PluginId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u))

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
})

/** User configuration file (config.json): per-plugin activation and raw settings. */
export const ModConfig = Schema.Struct({
  plugins: Schema.Record(Schema.String, PluginEntry).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({})),
  ),
})
export type ModConfig = typeof ModConfig.Type

/** Payload sent by the main-process loader to the renderer host before plugin bundles run. */
export const HostBoot = Schema.Struct({
  protocol: Schema.Int,
  /** Codex version (app.getVersion()), used by the core to pick its build profile. */
  appVersion: Schema.String,
  configs: Schema.Record(Schema.String, Schema.Unknown),
})
export type HostBoot = typeof HostBoot.Type
