import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect, Exit, Schema } from "effect"
import { useCallback, useMemo, useSyncExternalStore } from "react"

import { useService } from "../react/react-services.tsx"

/** How a setting appears in the generated settings section (see settingsSection). */
export interface SettingUi<A> {
  readonly label: string
  readonly description?: string
  /** Shows a select instead of a free field. */
  readonly options?: ReadonlyArray<{ readonly value: A; readonly label: string }>
}

/** A value persisted per plugin (for example the last search). Values must be JSON-compatible. */
export interface Setting<A> {
  readonly key: string
  readonly schema: Schema.ConstraintDecoder<A>
  readonly fallback: A
  readonly ui?: SettingUi<A>
}

export const defineSetting = <A>(
  key: string,
  schema: Schema.ConstraintDecoder<A>,
  fallback: A,
  ui?: SettingUi<A>,
): Setting<A> => (ui === undefined ? { key, schema, fallback } : { key, schema, fallback, ui })

/**
 * Storage behind useSetting: config.json through the main-process bridge (docs/adr/0013).
 * `read` returns the stored JSON text, or undefined.
 */
export class Settings extends Context.Service<
  Settings,
  {
    readonly read: (plugin: string, key: string) => string | undefined
    readonly write: (plugin: string, key: string, json: string) => void
    readonly subscribe: (listener: () => void) => () => void
  }
>()("@chatgpt-mod/sdk/Settings") {}

const decodeJson = <A>(setting: Setting<A>, json: string | undefined) => {
  if (json === undefined) return setting.fallback
  const decoded = Schema.decodeExit(Schema.fromJsonString(setting.schema))(json)
  return Exit.isSuccess(decoded) ? decoded.value : setting.fallback
}

/** Current value of one of the plugin's settings, for setup code and handlers (inject Settings). */
export const readSetting = <A>(setting: Setting<A>) =>
  Effect.gen(function* () {
    const settings = yield* Settings
    const plugin = yield* PluginContext
    return decodeJson(setting, settings.read(plugin.id, setting.key))
  })

/** React state persisted through the Settings service, scoped to the calling plugin. */
export const useSetting = <A>(setting: Setting<A>) => {
  const settings = useService(Settings)
  const plugin = useService(PluginContext).id
  const json = useSyncExternalStore(settings.subscribe, () => settings.read(plugin, setting.key))
  const value = useMemo(() => decodeJson(setting, json), [setting, json])
  const update = useCallback(
    (next: A) => {
      settings.write(plugin, setting.key, JSON.stringify(next))
    },
    [settings, plugin, setting],
  )
  return [value, update] as const
}
