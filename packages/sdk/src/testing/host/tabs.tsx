import { Effect } from "effect"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"

import {
  type Loadable,
  type RegisteredDestination,
  type RegisteredPanel,
  type Support,
  type TabInfo,
  type TabOpenOptions,
  type Tabs,
  type TabsView,
  writable,
} from "../../index.ts"
import { SURFACE_ATTRIBUTES } from "./attributes.ts"

const SUPPORTED: Support = { _tag: "Supported" }
const UNSUPPORTED: Support = { _tag: "Unsupported", reason: "unsupported in this test" }
const unsupported = (reason: string): Support => ({ _tag: "Unsupported", reason })

/**
 * Content of a plugin tab, as in the window: the registered component while its plugin runs, a
 * notice otherwise. The tab itself stays open after unload (docs/adr/0023).
 */
const content = (key: string, panel: RegisteredPanel | undefined) =>
  panel === undefined
    ? createElement("p", null, `Contenu indisponible : ${key} n'est pas actif.`)
    : createElement(panel.component, {})

export interface FakeTabsOptions {
  /** The app's own tabs already open in the chat on screen. */
  readonly appTabs?: ReadonlyArray<TabInfo>
  readonly supported: boolean
}

/** The strip of the chat on screen; plugin tabs render into elements of `root`. */
const makeStrip = (
  root: HTMLElement,
  panels: ReadonlyMap<string, RegisteredPanel>,
  options: FakeTabsOptions,
) => {
  let view: TabsView = { tabs: options.appTabs ?? [], active: null, fullView: false }
  const current = writable<Loadable<TabsView>>(
    options.supported
      ? { status: "ready", value: view }
      : { status: "unsupported", reason: "unsupported in this test" },
  )
  const rendered = new Map<string, { readonly element: HTMLElement; readonly root: Root }>()
  const update = (next: TabsView) => {
    view = next
    if (options.supported) current.set({ status: "ready", value: next })
  }
  const render = (key: string, panel: RegisteredPanel) => {
    const element = document.createElement("section")
    element.setAttribute(SURFACE_ATTRIBUTES.tab, key)
    root.append(element)
    const reactRoot = createRoot(element)
    reactRoot.render(content(key, panel))
    rendered.set(key, { element, root: reactRoot })
  }
  /** Shows the registered content of an open tab again, or the notice once its plugin unloaded. */
  const refresh = (key: string) => {
    rendered.get(key)?.root.render(content(key, panels.get(key)))
  }
  const remove = (id: string) => {
    const shown = rendered.get(id)
    shown?.root.unmount()
    shown?.element.remove()
    rendered.delete(id)
    const tabs = view.tabs.filter((tab) => tab.id !== id)
    update({ ...view, tabs, active: view.active === id ? (tabs.at(-1)?.id ?? null) : view.active })
  }
  return { current, view: () => view, update, render, refresh, remove, rendered }
}

type Strip = ReturnType<typeof makeStrip>

const openIn = (
  strip: Strip,
  panels: ReadonlyMap<string, RegisteredPanel>,
  plugin: string,
  tab: string,
  options: TabOpenOptions = {},
) =>
  Effect.sync(() => {
    const key = `${plugin}/${tab}`
    const panel = panels.get(key)
    if (panel === undefined) return unsupported(`${key} is not registered`)
    const view = strip.view()
    const known = view.tabs.some((entry) => entry.id === key)
    if (!known) strip.render(key, panel)
    const info: TabInfo = { id: key, title: panel.title, plugin, closable: true }
    const focus = options.focus ?? true
    strip.update({
      tabs: known ? view.tabs : [...view.tabs, info],
      active: focus ? key : view.active,
      fullView: focus ? (options.fullView ?? view.fullView) : view.fullView,
    })
    return SUPPORTED
  })

const onTab = (strip: Strip, id: string, action: () => void) =>
  Effect.sync(() => {
    if (!strip.view().tabs.some((tab) => tab.id === id)) return unsupported(`no tab ${id}`)
    action()
    return SUPPORTED
  })

/**
 * Tabs double: plugin tabs render into elements of `root` (SURFACE_ATTRIBUTES.tab =
 * "<plugin>/<tab>"), the app's tabs are plain entries, navigation entries are recorded and can be
 * clicked by the test.
 */
export const fakeTabs = (
  root: HTMLElement,
  panels: ReadonlyMap<string, RegisteredPanel>,
  options: FakeTabsOptions,
) => {
  const strip = makeStrip(root, panels, options)
  const destinations: Array<RegisteredDestination> = []
  const open: Tabs["Service"]["open"] = (plugin, tab, opening) =>
    options.supported ? openIn(strip, panels, plugin, tab, opening) : Effect.succeed(UNSUPPORTED)
  const service: Tabs["Service"] = {
    current: strip.current,
    open,
    activate: (id) =>
      onTab(strip, id, () => {
        strip.update({ ...strip.view(), active: id })
      }),
    close: (id) =>
      onTab(strip, id, () => {
        strip.remove(id)
      }),
    addDestination: (destination) =>
      Effect.acquireRelease(
        Effect.sync(() => destinations.push(destination)),
        () => Effect.sync(() => destinations.splice(destinations.indexOf(destination), 1)),
      ).pipe(Effect.as(options.supported ? SUPPORTED : UNSUPPORTED)),
  }
  /** What a test reads and clicks. */
  const handle = {
    /** Tabs of the chat on screen, selected tab and full view. */
    view: strip.view,
    /** Element of an open plugin tab ("<plugin>/<tab>"), or null. */
    tab: (key: string) => strip.rendered.get(key)?.element ?? null,
    /** Labels of the navigation entries added by plugins. */
    destinations: () => destinations.map((destination) => destination.label),
    /** Clicks the navigation entry `label`: opens its tab in full view. */
    navigate: async (label: string) => {
      const destination = destinations.find((entry) => entry.label === label)
      if (destination === undefined) throw new Error(`no navigation entry ${label}`)
      await act(() =>
        Effect.runPromise(open(destination.owner.id, destination.tab, { fullView: true })),
      )
    },
  }
  return { service, handle, refresh: strip.refresh }
}
