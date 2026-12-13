import { defineSetting, Settings, settingsSection, Slots } from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { CoreBridge } from "../traffic/channel.ts"

const PREFIX = "chatgpt-mod:"

/** Id of the core plugin: its settings live under config.json plugins["codex-adapter"]. */
export const CORE_ID = "codex-adapter"

/** Global switch of plugin approvals (docs/adr/0018). */
const AutoApprove = defineSetting("autoApprove", Schema.Boolean, true, {
  label: "Laisser les plugins approuver",
  description:
    "Désactivé : les approbations décidées par des plugins vous sont demandées par Codex ; leurs refus s'appliquent toujours.",
})

/** Current value of the switch (read on each request, so a change applies at once). */
export const autoApproveOf = (settings: Settings["Service"]) => () =>
  settings.read(CORE_ID, AutoApprove.key) !== "false"

/** The core's own section of the Mods settings page. */
export const coreSettingsSection = (slots: Slots["Service"], settings: Settings["Service"]) =>
  settingsSection([AutoApprove]).pipe(
    Effect.provideService(Slots, slots),
    Effect.provideService(Settings, settings),
  )

const listeners = () => {
  const set = new Set<() => void>()
  return {
    notify: () => {
      for (const listener of set) listener()
    },
    subscribe: (listener: () => void) => {
      set.add(listener)
      return () => {
        set.delete(listener)
      }
    },
  }
}

/** Fallback when the preload bridge is missing: localStorage of this profile, no config.json. */
const makeLocalSettings = (view: Window): Settings["Service"] => {
  const { notify, subscribe } = listeners()
  view.addEventListener("storage", notify)
  return {
    read: (plugin, key) => view.localStorage.getItem(`${PREFIX}${plugin}:${key}`) ?? undefined,
    write: (plugin, key, json) => {
      view.localStorage.setItem(`${PREFIX}${plugin}:${key}`, json)
      notify()
    },
    subscribe,
  }
}

const id = (plugin: string, key: string) => `${plugin}\u0000${key}`

const Changed = Schema.Struct({
  plugin: Schema.String,
  key: Schema.String,
  json: Schema.NullOr(Schema.String),
})

/**
 * Settings persisted in config.json by the main process (docs/adr/0013). Reads are synchronous
 * from the snapshot sent at boot, kept current by the change events every window receives;
 * a write updates this window at once and is then saved and broadcast by the main process.
 */
const makeBridgedSettings = (
  bridge: CoreBridge,
  initial: Readonly<Record<string, Readonly<Record<string, string>>>>,
) =>
  Effect.gen(function* () {
    const values = new Map<string, string>()
    for (const [plugin, entries] of Object.entries(initial)) {
      for (const [key, json] of Object.entries(entries)) values.set(id(plugin, key), json)
    }
    const { notify, subscribe } = listeners()
    const context = yield* Effect.context()
    const apply = (plugin: string, key: string, json: string | null) => {
      if (json === null) values.delete(id(plugin, key))
      else values.set(id(plugin, key), json)
      notify()
    }
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        bridge.on(bridge.channels.settingsChanged, (payload) => {
          const change = Option.getOrUndefined(Schema.decodeUnknownOption(Changed)(payload))
          if (change !== undefined) apply(change.plugin, change.key, change.json)
        }),
      ),
      (off) => Effect.sync(off),
    )
    return {
      read: (plugin, key) => values.get(id(plugin, key)),
      write: (plugin, key, json) => {
        apply(plugin, key, json)
        bridge
          .invoke(bridge.channels.settingsWrite, { plugin, key, json })
          .catch((error: unknown) => {
            Effect.runForkWith(context)(
              Effect.logWarning(`[chatgpt-mod] could not save ${plugin}/${key}`, error),
            )
          })
      },
      subscribe,
    } satisfies Settings["Service"]
  })

/** config.json through the preload bridge, or localStorage when the preload did not run. */
export const makeSettings = (
  view: Window,
  bridge: CoreBridge | undefined,
  initial: Readonly<Record<string, Readonly<Record<string, string>>>>,
) =>
  bridge === undefined
    ? Effect.succeed(makeLocalSettings(view))
    : makeBridgedSettings(bridge, initial)
