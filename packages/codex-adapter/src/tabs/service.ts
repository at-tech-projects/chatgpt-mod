import {
  type Loadable,
  type TabOpenOptions,
  type Tabs,
  type TabsView,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { DomWatcher } from "../page/dom.ts"
import { panelKey } from "../surfaces/panel-registry.ts"
import { chatScope, type ChatScope, findScope } from "./native.ts"
import { makeNavigation } from "./navigation.tsx"
import {
  type Ctx,
  LOADING_ATTEMPTS,
  makeCtx,
  remember,
  resolveNative,
  restorePlaceholders,
  SUPPORTED,
  unsupported,
} from "./state.ts"
import { EMPTY_VIEW, readStrip, sameView } from "./view.ts"
import { watchPaneSizes } from "./visibility.ts"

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
  if (scope === undefined) return
  restorePlaceholders(ctx, native, scope)
  remember(ctx, native, scope)
}

/** Follows the chat on screen: its scope changes when the user opens another chat. */
const refresh = (ctx: Ctx) => {
  const native = resolveNative(ctx)
  const scope = native === undefined ? undefined : findScope(ctx.doc, ctx.profile.tabs)
  if (scope?.raw !== ctx.state.scope?.raw || scope?.id !== ctx.state.scope?.id) {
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

const setFullView = (ctx: Ctx, scope: ChatScope, on: boolean) =>
  Effect.gen(function* () {
    yield* Effect.sleep("60 millis")
    const displayed = findScope(ctx.doc, ctx.profile.tabs)
    if (displayed?.raw !== scope.raw || displayed.id !== scope.id) return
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
    if (focus && options.fullView !== undefined) yield* setFullView(ctx, scope, options.fullView)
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

const SEARCH_POLLS = 120

/** Keeps the published strip in line with the chat on screen and the registered tabs. */
const follow = (ctx: Ctx, watcher: DomWatcher) =>
  Effect.gen(function* () {
    const syncPaneSizes =
      ctx.profile.tabs.paneWidth === "native"
        ? yield* watchPaneSizes(ctx.doc, ctx.profile.tabs, () => {
            publish(ctx)
          })
        : undefined
    const sync = () => {
      syncPaneSizes?.()
      refresh(ctx)
    }
    sync()
    yield* watcher.subscribe(sync)
    // A plugin registering its tab may have a remembered tab to reopen.
    const stop = ctx.panels.all.subscribe(() => {
      refresh(ctx)
    })
    yield* Effect.addFinalizer(() => Effect.sync(stop))
    // The DOM watcher runs per animation frame, which a hidden window does not get: until the
    // app's tab controller and the chat view are found, look again every second (bounded).
    yield* Effect.forkScoped(
      Effect.gen(function* () {
        for (let poll = 0; poll < SEARCH_POLLS && ctx.state.scope === undefined; poll += 1) {
          yield* Effect.sleep("1 second")
          refresh(ctx)
        }
      }),
    )
  })

/** What the conformance probe checks. */
const reportOf = (ctx: Ctx, windowPanel: string | null, placed: () => boolean) => () => {
  const native = windowPanel === null ? resolveNative(ctx, true) : undefined
  return {
    controller: native !== undefined,
    registry: native?.registry === true,
    scope: findScope(ctx.doc, ctx.profile.tabs) !== undefined,
    navigation: placed(),
    reason: native === undefined ? ctx.state.reason : null,
  }
}

/**
 * The app's tabs (docs/adr/0022): plugin tabs open in the app's own tab strip, in the chat on
 * screen, through the app's tab controller; the strip is observed through the chat's store.
 * `windowPanel` windows (opened for a panel) have no tabs.
 */
export const makeTabs = (
  doc: Document,
  profile: Ctx["profile"],
  watcher: DomWatcher,
  codexUi: Ctx["codexUi"],
  panels: Ctx["panels"],
  windowPanel: string | null,
) =>
  Effect.gen(function* () {
    const current = writable<Loadable<TabsView>>(
      windowPanel === null
        ? { status: "loading" }
        : { status: "unsupported", reason: "no tabs in a panel window" },
    )
    const ctx = makeCtx({ doc, profile, codexUi, panels, current })
    yield* Effect.addFinalizer(() => Effect.sync(() => ctx.state.unwatch?.()))
    if (windowPanel === null) yield* follow(ctx, watcher)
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
    return { service, report: reportOf(ctx, windowPanel, navigation.placed) }
  })

export type TabsHandle = Effect.Success<ReturnType<typeof makeTabs>>
