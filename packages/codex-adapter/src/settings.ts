import type { Settings } from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { CoreBridge } from "./traffic.ts"

const PREFIX = "chatgpt-mod:"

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
export const makeLocalSettings = (view: Window): Settings["Service"] => {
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
export const makeBridgedSettings = (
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
