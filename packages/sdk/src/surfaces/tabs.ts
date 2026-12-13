import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect } from "effect"
import type { Scope } from "effect"
import { useCallback, useMemo } from "react"

import type { Support } from "../composer/service.ts"
import { useService } from "../react/react-services.tsx"
import { type Loadable, type Readable, useReadable } from "../reactivity/readable.ts"
import { type Setting, useSetting } from "../settings/settings.ts"
import { type Panel, registerPanel } from "./panels.ts"
import type { Owner } from "./slots.tsx"

/**
 * A plugin view shown as a tab of the app (docs/adr/0022). A tab is a panel (same registry,
 * same component binding) with an icon, an optional persisted state and an optional entry in
 * the app's main navigation.
 */
export interface Tab<S = unknown> extends Panel {
  /** State kept across restarts (config.json), read with useTabState; needs Settings in inject. */
  readonly state?: Setting<S>
  /** Adds an entry to the app's main navigation that opens the tab in full view. */
  readonly navigation?: { readonly label?: string }
}

/** Declares a tab; keeps its exact type, so useTabState knows the type of its state. */
export const defineTab = <T extends Tab>(tab: T): T => tab

/** A tab of the chat on screen: one of the app's own tabs or a plugin tab. */
export interface TabInfo {
  /** "<plugin>/<tab>" for plugin tabs; an opaque id for the app's own tabs. */
  readonly id: string
  readonly title: string
  /** Plugin owning the tab, or null for the app's tabs (changes, browser, files…). */
  readonly plugin: string | null
  readonly closable: boolean
}

/** The tab strip of the chat on screen (each chat has its own tabs, like in the app). */
export interface TabsView {
  /** In strip order. */
  readonly tabs: ReadonlyArray<TabInfo>
  /** Id of the selected tab, or null. */
  readonly active: string | null
  /** The selected tab fills the window ("full view") instead of sitting next to the chat. */
  readonly fullView: boolean
}

export interface TabOpenOptions {
  /** Select the tab and show the tab panel (default true). */
  readonly focus?: boolean
  /** Set full view on focus. Explicit false returns to split view. Omit to keep the layout. */
  readonly fullView?: boolean
}

/** A navigation entry added by a plugin: it opens the plugin's tab `tab` in full view. */
export interface RegisteredDestination {
  readonly owner: Owner
  readonly tab: string
  readonly label: string
  readonly icon?: string
}

/** The app's tabs, implemented by the core for each Codex build (inject `Tabs`). */
export class Tabs extends Context.Service<
  Tabs,
  {
    /** Tabs of the chat on screen; "unsupported" when this build or window has no tab strip. */
    readonly current: Readable<Loadable<TabsView>>
    /** Opens (or selects) a registered tab of `plugin` in the chat on screen. */
    readonly open: (plugin: string, tab: string, options?: TabOpenOptions) => Effect.Effect<Support>
    readonly activate: (id: string) => Effect.Effect<Support>
    readonly close: (id: string) => Effect.Effect<Support>
    readonly addDestination: (
      destination: RegisteredDestination,
    ) => Effect.Effect<Support, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/Tabs") {}

const SUPPORTED: Support = { _tag: "Supported" }

const tabKey = (plugin: string, tab: string) => `${plugin}/${tab}`

/**
 * Makes `tab` openable until the plugin stops, and adds its navigation entry when it declares
 * one (inject `Panels` and `Tabs`). Returns the support of the navigation entry.
 */
export const registerTab = <S>(tab: Tab<S>) =>
  Effect.gen(function* () {
    yield* registerPanel(tab)
    if (tab.navigation === undefined) return SUPPORTED
    const tabs = yield* Tabs
    const plugin = yield* PluginContext
    return yield* tabs.addDestination({
      owner: { id: plugin.id, name: plugin.name },
      tab: tab.id,
      label: tab.navigation.label ?? tab.title,
      ...(tab.icon === undefined ? {} : { icon: tab.icon }),
    })
  })

/** Opens one of the plugin's registered tabs from an Effect (setup, event handler). */
export const openTab = <S>(tab: Tab<S>, options?: TabOpenOptions) =>
  Effect.gen(function* () {
    const tabs = yield* Tabs
    const plugin = yield* PluginContext
    return yield* tabs.open(plugin.id, tab.id, options)
  })

const NO_TABS: TabsView = { tabs: [], active: null, fullView: false }

/**
 * Tabs of the chat on screen, and actions on them. `open` takes one of the plugin's registered
 * tabs; `activate` and `close` take any tab id, the app's own included.
 */
export const useTabs = () => {
  const tabs = useService(Tabs)
  const plugin = useService(PluginContext).id
  const current = useReadable(tabs.current)
  const open = useCallback(
    <S>(tab: Tab<S>, options?: TabOpenOptions) =>
      Effect.runPromise(tabs.open(plugin, tab.id, options)),
    [tabs, plugin],
  )
  const activate = useCallback((id: string) => Effect.runPromise(tabs.activate(id)), [tabs])
  const close = useCallback((id: string) => Effect.runPromise(tabs.close(id)), [tabs])
  const view = current.status === "ready" ? current.value : NO_TABS
  return {
    supported: current.status !== "unsupported",
    ...view,
    open,
    activate,
    close,
  }
}

/** One of the plugin's tabs: whether it is open or selected in the chat on screen, and actions. */
export const useTab = <S>(tab: Tab<S>) => {
  const { tabs, active, fullView, open, activate, close } = useTabs()
  const plugin = useService(PluginContext).id
  const id = tabKey(plugin, tab.id)
  return useMemo(
    () => ({
      id,
      isOpen: tabs.some((entry) => entry.id === id),
      isActive: active === id,
      fullView: active === id && fullView,
      open: (options?: TabOpenOptions) => open(tab, options),
      activate: () => activate(id),
      close: () => close(id),
    }),
    [id, tabs, active, fullView, open, activate, close, tab],
  )
}

/** The persisted state of a tab that declares one (`state: defineSetting(...)`). */
export const useTabState = <S>(tab: Tab<S> & { readonly state: Setting<S> }) =>
  useSetting(tab.state)
