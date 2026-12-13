import type { RegisteredPanel } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { CodexReact } from "../codex-react/modules.ts"
import { isObject, method, prop } from "../codex-react/reflect.ts"
import { panelKey, type PanelRegistry } from "../surfaces/panel-registry.ts"
import { contentIsland, iconIsland } from "./content.tsx"
import type { Controller, Registry } from "./native.ts"
import type { Ctx } from "./state.ts"
import { initialTabWidth, INSPECTOR_WIDTH } from "./width.ts"

/** Kind of every plugin tab in the app's registry and in the layouts it saves per chat. */
const PLUGIN_TAB_KIND = "chatgpt-mod:tab"
const PREFIX = "chatgpt-mod:"

const nativeTabId = (key: string) => `${PREFIX}${key}`
/** "<plugin>/<panel>" of a plugin tab id, or undefined for the app's own tabs. */
export const keyOfTab = (id: string) =>
  id.startsWith(PREFIX) ? id.slice(PREFIX.length) : undefined

/** Plugin and panel of a plugin tab, from its props or its saved route params. */
const paramsOf = (value: unknown) => {
  const plugin = prop(value, "plugin")
  const panel = prop(value, "panel")
  return typeof plugin === "string" && typeof panel === "string" ? { plugin, panel } : undefined
}

/** A saved plugin tab the app could not restore yet (shown as a placeholder): its panel key. */
export const placeholderKey = (entry: unknown, placeholderKind: string) => {
  if (prop(entry, "kind") !== placeholderKind) return
  const route = prop(entry, "durableRoute")
  if (prop(route, "kind") !== PLUGIN_TAB_KIND) return
  const params = paramsOf(prop(route, "params"))
  return params === undefined ? undefined : panelKey(params.plugin, params.panel)
}

export interface PluginTabType {
  /** Opens (or selects, or replaces the placeholder of) a plugin tab in a chat scope. */
  readonly openIn: (scope: object, panel: RegisteredPanel, focus: boolean, id?: string) => void
}

const RESTORE_POLLS = 50

type OpenIn = PluginTabType["openIn"]

const keyOfProps = (props: unknown) => {
  const params = paramsOf(props)
  return params === undefined ? undefined : panelKey(params.plugin, params.panel)
}

/** Restores a saved plugin tab once its plugin registered the panel (bounded wait). */
const makeRestore = (panels: PanelRegistry, openIn: OpenIn) => (request: unknown) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const descriptor = prop(request, "descriptor")
      const key = keyOfProps(prop(descriptor, "params"))
      const scope = prop(request, "scope")
      if (key === undefined || !isObject(scope)) return false
      for (let poll = 0; poll < RESTORE_POLLS && panels.get(key) === undefined; poll += 1) {
        yield* Effect.sleep("200 millis")
      }
      const panel = panels.get(key)
      if (panel === undefined || method(request, "isDisconnected")?.() === true) return false
      const id = prop(descriptor, "tabId")
      const focus = prop(request, "revealAndFocus") === true
      openIn(scope, panel, focus, typeof id === "string" ? id : undefined)
      return true
    }),
  )

/** Codex 26.1209 keys the live split ratio by the identity of this object. */
const paneWidthFor = ({ panels, doc, profile }: Ctx) => {
  const legacy = { defaultWidth: INSPECTOR_WIDTH, storageKey: "chatgpt-mod:inspector-width:v1" }
  const widths = new WeakMap<RegisteredPanel, { initialWidth: (available: number) => number }>()
  return (props: unknown) => {
    const key = keyOfProps(props)
    if (key === undefined) return
    const panel = panels.get(key)
    if (panel === undefined) return
    if (profile.tabs.paneWidth === "stored") return legacy
    let width = widths.get(panel)
    if (width === undefined) {
      width = { initialWidth: (available) => initialTabWidth(doc, key, available) }
      widths.set(panel, width)
    }
    return width
  }
}

const typeFields = (codex: CodexReact, ctx: Ctx, openIn: OpenIn) => ({
  kind: PLUGIN_TAB_KIND,
  Component: contentIsland(codex, ctx.panels, keyOfProps),
  paneWidth: paneWidthFor(ctx),
  isAvailable: () => true,
  showInNewTabLauncher: false,
  dropDestinations: ["right"],
  durableRoute: {
    version: 1,
    // Chat layouts live in the app data shared with the official app: plugin tabs stay out of
    // them (the core remembers them, tabs/memory.ts); undo-close still uses serialize/restore.
    shouldPersist: () => false,
    serialize: (_scope: unknown, props: unknown) => ({
      kind: PLUGIN_TAB_KIND,
      payloadVersion: 1,
      params: paramsOf(props) ?? null,
    }),
    restore: makeRestore(ctx.panels, openIn),
  },
})

/**
 * The single tab type of plugin tabs, registered in the app's registry so the app saves them in
 * each chat's layout and restores them (also "reopen closed tab"). Restoring waits for the
 * plugin to register its panel; the app shows its placeholder meanwhile.
 */
export const makePluginTabType = (
  codex: CodexReact,
  controller: Controller,
  ctx: Ctx,
  registry: Registry | undefined,
): PluginTabType => {
  const TabIcon = iconIsland(codex, 16)
  let type: object = {}
  const openIn: OpenIn = (scope, panel, focus, id) => {
    const key = panelKey(panel.owner.id, panel.id)
    controller.call("openTab", scope, type, {
      id: id ?? nativeTabId(key),
      kind: PLUGIN_TAB_KIND,
      title: panel.title,
      ...(panel.icon === undefined ? {} : { icon: codex.element(TabIcon, { name: panel.icon }) }),
      props: { plugin: panel.owner.id, panel: panel.id },
      revealAndFocus: focus,
    })
  }
  // The registry keeps the first type of a kind: a core reloaded in this page updates it.
  const existing = registry?.get(PLUGIN_TAB_KIND)
  const fresh = typeFields(codex, ctx, openIn)
  type = isObject(existing) ? Object.assign(existing, fresh) : fresh
  if (!isObject(existing)) registry?.register(type)
  return { openIn }
}
