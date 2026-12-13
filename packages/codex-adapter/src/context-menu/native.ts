import type { MenuTarget, ResolvedMenuEntry } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { BuildProfile } from "../profiles.ts"
import type { CoreBridge } from "../traffic/channel.ts"
import { ENTRY_PREFIX, entryOf, nativeSection } from "./entries.ts"
import { svgIcon } from "./icons.ts"
import type { Triggers } from "./trigger.ts"

/** The plugin entries registered in this window. */
export interface MenuEntries {
  readonly active: () => boolean
  readonly entriesFor: (targets: ReadonlyArray<MenuTarget>) => ReadonlyArray<ResolvedMenuEntry>
}

interface Shown {
  readonly menu: number
  readonly entries: ReadonlyArray<ResolvedMenuEntry>
}

const counter = () => {
  let next = 0
  return () => {
    next += 1
    return next
  }
}

const isList = (value: unknown): value is ReadonlyArray<unknown> => Array.isArray(value)

/**
 * Native menus the page builds (links on 26.1201): the preload appends the plugin entries to the
 * request and turns the reply naming one of them into "nothing chosen" for the page, after
 * running the entry. False when the preload or the page cannot do it.
 */
export const interceptPageMenus = (
  view: Window,
  profile: BuildProfile,
  bridge: CoreBridge,
  triggers: Triggers,
  menus: MenuEntries,
) =>
  Effect.gen(function* () {
    const interceptReply = bridge.interceptReply
    const page = profile.menus.page
    if (interceptReply === undefined || !page.available(view)) return false
    let shown: Shown | null = null
    const nextMenu = counter()
    const extend = (items: unknown) => {
      const trigger = menus.active() ? triggers.take() : null
      if (!isList(items) || trigger === null) return items
      const entries = menus.entriesFor(trigger.targets)
      if (entries.length === 0) return items
      const menu = nextMenu()
      shown = { menu, entries }
      const line = { id: `${ENTRY_PREFIX}${menu}:line`, label: "", enabled: false, separator: true }
      return [...items, ...page.toItems([line, ...nativeSection(entries, menu, svgIcon)])]
    }
    const route = (reply: unknown) => {
      const id = page.chosen(reply)
      if (id === null || !id.startsWith(ENTRY_PREFIX)) return reply
      entryOf(shown, id)?.select?.()
      return page.nothing
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => [
        bridge.intercept(page.channel, extend),
        interceptReply(page.channel, route),
      ]),
      (offs) =>
        Effect.sync(() => {
          for (const off of offs) off()
        }),
    )
    return true
  })

const chosenId = (payload: unknown) => {
  const id: unknown =
    typeof payload === "object" && payload !== null ? Reflect.get(payload, "id") : null
  return typeof id === "string" ? id : null
}

/**
 * Menus the main process builds (selection, editable fields, messages): when the page lets a
 * right click through (the event is not default-prevented), the entries are handed to the main
 * process before it receives the click, and the chosen one comes back as an event.
 */
export const prepareMainMenus = (
  view: Window,
  bridge: CoreBridge,
  triggers: Triggers,
  menus: MenuEntries,
  icon: (name: string | null) => string | null,
) =>
  Effect.gen(function* () {
    let shown: Shown | null = null
    const nextMenu = counter()
    const runFork = Effect.runForkWith(yield* Effect.context())
    const onContextMenu = (event: Event) => {
      if (event.defaultPrevented || !menus.active()) return
      const trigger = triggers.take()
      const entries = trigger?.event === event ? menus.entriesFor(trigger.targets) : []
      const menu = nextMenu()
      shown = { menu, entries }
      const items = entries.length === 0 ? [] : nativeSection(entries, menu, icon)
      runFork(
        Effect.tryPromise(() => bridge.invoke(bridge.channels.contextMenuPrepare, { items })).pipe(
          Effect.ignore,
        ),
      )
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        view.addEventListener("contextmenu", onContextMenu)
        return bridge.on(bridge.channels.contextMenuSelect, (payload) => {
          const id = chosenId(payload)
          if (id !== null) entryOf(shown, id)?.select?.()
        })
      }),
      (off) =>
        Effect.sync(() => {
          view.removeEventListener("contextmenu", onContextMenu)
          off()
        }),
    )
  })
