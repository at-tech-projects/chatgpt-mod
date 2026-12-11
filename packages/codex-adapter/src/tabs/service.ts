import {
  type Loadable,
  type Support,
  type TabOpenOptions,
  type Tabs,
  type TabsView,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { CodexUiStatus } from "../codex-react/index.ts"
import type { DomWatcher } from "../dom.ts"
import { panelKey, type PanelRegistry } from "../panel-registry.ts"
import type { BuildProfile } from "../profiles.ts"
import {
  type ChatScope,
  chatScope,
  type Controller,
  findController,
  findRegistry,
  findScope,
} from "./native.ts"
import { makeNavigation } from "./navigation.tsx"
import { makePluginTabType, type PluginTabType } from "./plugin-type.ts"
import { EMPTY_VIEW, readStrip, sameView, type StripTab } from "./view.ts"

interface Native {
  readonly controller: Controller
  readonly registry: boolean
  readonly type: PluginTabType
}

interface Ctx {
  readonly doc: Document
  readonly profile: BuildProfile
  readonly codexUi: CodexUiStatus
  readonly panels: PanelRegistry
  readonly current: ReturnType<typeof writable<Loadable<TabsView>>>
  readonly state: {
    native: Native | undefined
    attempts: number
    lastAttempt: number
    reason: string
    scope: ChatScope | undefined
    unwatch: (() => void) | undefined
    strip: ReadonlyArray<StripTab>
    readonly replacing: Set<string>
  }
}

const SUPPORTED: Support = { _tag: "Supported" }
const unsupported = (reason: string): Support => ({ _tag: "Unsupported", reason })
/** The controller loads with the app's chunks: searched again at most every 2 s. */
const RETRY_MS = 2000
const LOADING_ATTEMPTS = 5

const resolveNative = (ctx: Ctx, force = false): Native | undefined => {
  const { state, codexUi } = ctx
  if (state.native !== undefined) return state.native
  if (codexUi._tag === "Unavailable") {
    state.reason = `the app's React was not found: ${codexUi.reason}`
    state.attempts = LOADING_ATTEMPTS
    return undefined
  }
  const now = Date.now()
  if (!force && now - state.lastAttempt < RETRY_MS) return undefined
  state.lastAttempt = now
  state.attempts += 1
  const codex = codexUi.ui.react
  const controller = findController(codex.modules, ctx.profile.tabs)
  if (controller === undefined) {
    state.reason = "the app's tab controller was not found"
    return undefined
  }
  const registry = findRegistry(codex.modules, ctx.profile.tabs)
  const type = makePluginTabType(codex, controller, ctx.panels, registry)
  state.native = { controller, registry: registry !== undefined, type }
  return state.native
}

/** Saved plugin tabs the app showed as placeholders are reopened once their plugin is back. */
const restorePlaceholders = (ctx: Ctx, native: Native, scope: ChatScope) => {
  for (const tab of ctx.state.strip) {
    const panel = tab.placeholder === undefined ? undefined : ctx.panels.get(tab.placeholder)
    if (panel === undefined || ctx.state.replacing.has(tab.nativeId)) continue
    ctx.state.replacing.add(tab.nativeId)
    queueMicrotask(() => {
      native.type.openIn(scope.raw, panel, false, tab.nativeId)
      ctx.state.replacing.delete(tab.nativeId)
    })
  }
}

const publish = (ctx: Ctx) => {
  const { native, scope } = ctx.state
  if (native === undefined) {
    if (ctx.state.attempts >= LOADING_ATTEMPTS) {
      ctx.current.set({ status: "unsupported", reason: ctx.state.reason })
    }
    return
  }
  const strip =
    scope === undefined
      ? { tabs: [], view: EMPTY_VIEW }
      : readStrip(ctx.doc, ctx.profile.tabs, native.controller, scope)
  ctx.state.strip = strip.tabs
  const previous = ctx.current.get()
  if (previous.status !== "ready" || !sameView(previous.value, strip.view)) {
    ctx.current.set({ status: "ready", value: strip.view })
  }
  if (scope !== undefined) restorePlaceholders(ctx, native, scope)
}

/** Follows the chat on screen: its scope changes when the user opens another chat. */
const refresh = (ctx: Ctx) => {
  const native = resolveNative(ctx)
  const scope = native === undefined ? undefined : findScope(ctx.doc, ctx.profile.tabs)
  if (scope?.raw !== ctx.state.scope?.raw) {
    ctx.state.unwatch?.()
    ctx.state.scope = scope
    ctx.state.unwatch =
      native === undefined || scope === undefined
        ? undefined
        : scope.watch((get) => {
            get(native.controller.tabs)
            get(native.controller.active)
            queueMicrotask(() => {
              publish(ctx)
            })
          })
  }
  publish(ctx)
}

const setFullView = (ctx: Ctx, on: boolean) =>
  Effect.gen(function* () {
    yield* Effect.sleep("60 millis")
    const { layout, layoutToggle } = ctx.profile.tabs
    const current = ctx.doc.querySelector(layout.selector)?.getAttribute(layout.attribute)
    if ((current === layout.full) !== on) {
      ctx.doc.querySelector<HTMLElement>(layoutToggle)?.click()
    }
  })

const open = (ctx: Ctx, plugin: string, tab: string, options: TabOpenOptions = {}) =>
  Effect.gen(function* () {
    const key = panelKey(plugin, tab)
    const panel = ctx.panels.get(key)
    if (panel === undefined) return unsupported(`tab ${key} is not registered`)
    const native = resolveNative(ctx, true)
    if (native === undefined) return unsupported(ctx.state.reason)
    const scope = yield* chatScope(ctx.doc, ctx.profile)
    if (scope === undefined) return unsupported("no chat view to open the tab in")
    const focus = options.focus ?? true
    native.type.openIn(scope.raw, panel, focus)
    if (focus && options.fullView === true) yield* setFullView(ctx, true)
    refresh(ctx)
    return SUPPORTED
  })

const act = (ctx: Ctx, id: string, name: "activateTab" | "closeTab") =>
  Effect.sync(() => {
    refresh(ctx)
    const { native, scope } = ctx.state
    const tab = ctx.state.strip.find((entry) => entry.info.id === id)
    if (native === undefined || scope === undefined || tab === undefined) {
      return unsupported(`no tab ${id} in the chat on screen`)
    }
    native.controller.call(name, scope.raw, tab.nativeId)
    refresh(ctx)
    return SUPPORTED
  })

const initialState = (): Ctx["state"] => ({
  native: undefined,
  attempts: 0,
  lastAttempt: 0,
  reason: "not searched yet",
  scope: undefined,
  unwatch: undefined,
  strip: [],
  replacing: new Set(),
})

/**
 * The app's tabs (docs/adr/0022): plugin tabs open in the app's own tab strip, in the chat on
 * screen, through the app's tab controller; the strip is observed through the chat's store.
 * `windowPanel` windows (opened for a panel) have no tabs.
 */
export const makeTabs = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  codexUi: CodexUiStatus,
  panels: PanelRegistry,
  windowPanel: string | null,
) =>
  Effect.gen(function* () {
    const current = writable<Loadable<TabsView>>(
      windowPanel === null
        ? { status: "loading" }
        : { status: "unsupported", reason: "no tabs in a panel window" },
    )
    const ctx: Ctx = { doc, profile, codexUi, panels, current, state: initialState() }
    yield* Effect.addFinalizer(() => Effect.sync(() => ctx.state.unwatch?.()))
    if (windowPanel === null) {
      refresh(ctx)
      yield* watcher.subscribe(() => {
        refresh(ctx)
      })
    }
    const openTab = (plugin: string, tab: string, options?: TabOpenOptions) =>
      open(ctx, plugin, tab, options)
    const navigation = yield* makeNavigation(doc, profile.tabs, watcher, current, openTab)
    const service: Tabs["Service"] = {
      current,
      open: openTab,
      activate: (id) => act(ctx, id, "activateTab"),
      close: (id) => act(ctx, id, "closeTab"),
      addDestination: (destination) =>
        windowPanel === null
          ? navigation.add(destination)
          : Effect.succeed(unsupported("no navigation in a panel window")),
    }
    /** What the conformance probe checks. */
    const report = () => {
      const native = windowPanel === null ? resolveNative(ctx, true) : undefined
      return {
        controller: native !== undefined,
        registry: native?.registry === true,
        scope: findScope(doc, profile.tabs) !== undefined,
        navigation: navigation.placed(),
        reason: native === undefined ? ctx.state.reason : null,
      }
    }
    return { service, report }
  })

export type TabsHandle = Effect.Success<ReturnType<typeof makeTabs>>
