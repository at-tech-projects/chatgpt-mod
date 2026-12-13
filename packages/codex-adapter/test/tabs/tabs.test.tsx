import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  definePlugin,
  defineTab,
  Panels,
  registerTab,
  Tabs,
  useTab,
  useTabs,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Schema } from "effect"
import * as React from "react"
import * as ReactDom from "react-dom"
import * as ReactDomClient from "react-dom/client"

import { setFakeModules } from "../fixtures/fake-app-runtime.ts"
import { fixture, startCore } from "../harness.ts"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
  setFakeModules(null)
  localStorage.clear()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

interface AppTab {
  readonly tabId: string
  readonly title: string
  readonly kind?: string
  readonly isClosable: boolean
  readonly tabType: { readonly Component?: React.ComponentType<Record<string, unknown>> }
  readonly props?: object
  readonly durableRoute?: object
}

const TABS = {}
const ACTIVE = {}

/** The chat's store, as the app's scopes: get/watch on atoms and the chat id in `value`. */
const makeScope = (initial: ReadonlyArray<AppTab>) => {
  let tabs = initial
  let active: AppTab | undefined
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const read = (atom: unknown): unknown => {
    if (atom === TABS) return tabs
    return atom === ACTIVE ? active : undefined
  }
  return {
    value: { clientThreadId: "client-new-thread:1" },
    get: read,
    tabs: () => tabs,
    setTabs: (next: ReadonlyArray<AppTab>) => {
      tabs = next
      notify()
    },
    setActive: (tab: AppTab | undefined) => {
      active = tab
      notify()
    },
    watch: (listener: (reader: { get: typeof read }) => void) => {
      const run = () => {
        listener({ get: read })
      }
      run()
      listeners.add(run)
      return () => listeners.delete(run)
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

type AppScope = ReturnType<typeof makeScope>
const tabsOf = (scope: AppScope) => scope.tabs()

const objectOr = (value: unknown) => (typeof value === "object" && value !== null ? value : {})

/** The app's tab panel controller ("right"): its methods take the scope first. */
const controller = {
  panelId: "right",
  tabs$: TABS,
  activeTab$: ACTIVE,
  openTab: (scope: AppScope, tabType: AppTab["tabType"], options: Record<string, unknown>) => {
    const id = String(options["id"])
    const tab: AppTab = {
      tabId: id,
      title: String(options["title"]),
      kind: String(options["kind"]),
      isClosable: true,
      tabType,
      props: objectOr(options["props"]),
    }
    const tabs = scope.tabs()
    const known = tabs.some((entry) => entry.tabId === id)
    scope.setTabs(known ? tabs.map((entry) => (entry.tabId === id ? tab : entry)) : [...tabs, tab])
    if (options["revealAndFocus"] === true) scope.setActive(tab)
    return id
  },
  closeTab: (scope: AppScope, id: string) => {
    scope.setTabs(scope.tabs().filter((tab) => tab.tabId !== id))
  },
  activateTab: (scope: AppScope, id: string) => {
    scope.setActive(scope.tabs().find((tab) => tab.tabId === id))
  },
}

/** A tab type as the app's registry keeps it (the adapter registers the plugin tab type). */
interface RegisteredType {
  readonly kind: string
  readonly paneWidth?: (props: unknown) => Split | undefined
  readonly durableRoute?: {
    readonly serialize: (scope: unknown, props: unknown) => unknown
    readonly restore: (request: unknown) => Promise<boolean>
    readonly shouldPersist?: () => boolean
  }
}

type Split = { storageKey: string; defaultWidth: number } | { initialWidth(px: number): number }

/** The app's registry of tab types, with the type it always registers. */
const kinds = new Map<string, RegisteredType>()
function lookup(kind: string) {
  return kinds.get(kind)
}
function register(type: RegisteredType) {
  if (!kinds.has(type.kind)) kinds.set(type.kind, type)
}

const Scope = React.createContext<unknown>(null)

/** Renders the tabs of the strip with their type's Component, like the app's tab panel. */
const Strip = ({ scope }: { readonly scope: AppScope }) => {
  const tabs = React.useSyncExternalStore(scope.subscribe, () => tabsOf(scope))
  return tabs.map((tab) => {
    const Component = tab.tabType.Component
    return Component === undefined ? null : (
      <section key={tab.tabId} data-tab={tab.tabId}>
        <Component {...tab.props} tabId={tab.tabId} isActive />
      </section>
    )
  })
}

const Shell = ({ scope }: { readonly scope: AppScope }) => {
  const [layout, setLayout] = React.useState("split")
  return (
    <Scope value={scope}>
      <nav>
        <div>
          <div>
            <button type="button" data-sidebar-destination="builtin:home" />
          </div>
          <button type="button" data-sidebar-destination="builtin:automations" />
        </div>
      </nav>
      <div data-app-shell-workspace-layout={layout}>
        <button
          type="button"
          data-app-shell-workspace-layout-toggle="right-panel"
          onClick={() => {
            setLayout((current) => (current === "full" ? "split" : "full"))
          }}
        />
        <main data-app-shell-main-surface="">
          <Strip scope={scope} />
        </main>
      </div>
    </Scope>
  )
}

const startApp = (initial: ReadonlyArray<AppTab> = []) => {
  kinds.clear()
  kinds.set("unrestored-route", { kind: "unrestored-route" })
  setFakeModules({
    r1: { exports: React },
    r2: { exports: ReactDomClient },
    r3: { exports: ReactDom },
    shell: { exports: { It: controller } },
    registry: { exports: { Br: lookup, nO: register } },
  })
  const script = document.createElement("script")
  script.setAttribute("type", "module")
  const file = `${import.meta.dir}/../fixtures/fake-app-runtime.ts`
  script.setAttribute("src", Bun.pathToFileURL(file).href)
  document.head.append(script)
  const scope = makeScope(initial)
  const root = document.createElement("div")
  document.body.append(root)
  act(() => {
    ReactDomClient.createRoot(root).render(<Shell scope={scope} />)
  })
  return scope
}

const Board = () => {
  const { tabs } = useTabs()
  const self = useTab(BoardTab)
  return <p>{`board: ${tabs.length} tab(s), active ${String(self.isActive)}`}</p>
}
const BoardTab = defineTab({
  id: "board",
  title: "Board",
  icon: "palette",
  component: Board,
  navigation: { label: "Board" },
})
const boardPlugin = definePlugin({
  id: "board",
  inject: [Panels, Tabs],
  config: Schema.Struct({}),
  setup: () => registerTab(BoardTab),
})

const settle = () =>
  act(async () => {
    await Effect.runPromise(Effect.sleep("150 millis"))
  })

let captured: Tabs["Service"] | undefined
const probePlugin = definePlugin({
  id: "probe",
  inject: [Tabs],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      captured = yield* Tabs
    }),
})
const tabsService = () => {
  if (captured === undefined) throw new Error("the Tabs service was not published")
  return captured
}

const BOARD_ID = "chatgpt-mod:board/board"
const layout = () =>
  document.querySelector<HTMLElement>("[data-app-shell-workspace-layout]")?.dataset[
    "appShellWorkspaceLayout"
  ]

test("a navigation entry opens the plugin tab in the app's strip, in full view", async () => {
  const scope = startApp()
  const core = await startCore([boardPlugin])
  await settle()
  const host = document.querySelector("[data-chatgpt-mod-navigation]")?.previousElementSibling
  expect(host instanceof HTMLElement ? host.dataset["sidebarDestination"] : null).toBe(
    "builtin:automations",
  )
  const entry = document.querySelector<HTMLElement>('[data-chatgpt-mod-destination="board/board"]')
  act(() => {
    entry?.click()
  })
  await settle()
  expect(tabsOf(scope).map((tab) => tab.tabId)).toEqual([BOARD_ID])
  expect(document.querySelector(`[data-tab="${BOARD_ID}"]`)?.textContent).toBe(
    "board: 1 tab(s), active true",
  )
  expect(layout()).toBe("full")
  expect(entry?.getAttribute("aria-current")).toBe("page")
  expect(kinds.has("chatgpt-mod:tab")).toBe(true)
  expect(kinds.get("chatgpt-mod:tab")?.paneWidth?.(tabsOf(scope)[0]?.props)).toEqual({
    defaultWidth: 336,
    storageKey: "chatgpt-mod:inspector-width:v1",
  })
  await core.close()
  expect(document.querySelector("[data-chatgpt-mod-navigation]")).toBeNull()
})

test("26.1209 gives the plugin a stable native pane without changing the review tab or its width", async () => {
  const review = { tabId: "review", title: "Changes", isClosable: true, tabType: {} }
  const scope = startApp([review])
  const core = await startCore([boardPlugin, probePlugin], { appVersion: "26.1209.22210" })
  try {
    const tabs = tabsService()
    await act(() => Effect.runPromise(tabs.open("board", "board")))
    const props = tabsOf(scope)[1]?.props
    const paneWidth = kinds.get("chatgpt-mod:tab")?.paneWidth
    document.body.insertAdjacentHTML("beforeend", await fixture("tab-split-26.1209.html"))
    const grip = document.querySelector('[role="separator"]')
    const pane = paneWidth?.(props)
    if (!grip || !pane || !("initialWidth" in pane)) throw new Error("Missing native split")
    expect(pane.initialWidth(1280 - 260)).toBe(336)
    expect(pane.initialWidth(780)).toBe(320)
    expect(paneWidth?.({ plugin: "board", panel: "missing" })).toBeUndefined()
    expect(layout()).toBe("split")
    grip.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowLeft", bubbles: true }))
    await settle()
    expect(pane.initialWidth(1020)).toBe(406)
    await act(() => Effect.runPromise(tabs.activate("review")))
    grip.setAttribute("aria-valuenow", "600")
    grip.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))
    await settle()
    expect(pane.initialWidth(1020)).toBe(406)
    expect(tabsOf(scope)[0]).toBe(review)
    expect(review.tabType).toEqual({})
    await act(() => Effect.runPromise(tabs.activate("board/board")))
    expect(paneWidth?.(props)).toBe(pane)
    await act(() => Effect.runPromise(tabs.open("board", "board", { fullView: true })))
    expect(layout()).toBe("full")
    grip.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))
    await settle()
    expect(pane.initialWidth(1020)).toBe(406)
    await act(() => Effect.runPromise(tabs.open("board", "board", { fullView: false })))
    expect(layout()).toBe("split")
  } finally {
    await core.close()
  }
})

test("saved plugin tabs come back: placeholder replaced, registry restore", async () => {
  const placeholder: AppTab = {
    tabId: BOARD_ID,
    title: "Onglet indisponible",
    kind: "unrestored-route",
    isClosable: true,
    tabType: {},
    durableRoute: {
      kind: "chatgpt-mod:tab",
      payloadVersion: 1,
      params: { plugin: "board", panel: "board" },
    },
  }
  const scope = startApp([placeholder])
  const core = await startCore([boardPlugin])
  await settle()
  expect(tabsOf(scope).map((tab) => tab.kind)).toEqual(["chatgpt-mod:tab"])
  expect(document.querySelector(`[data-tab="${BOARD_ID}"]`)?.textContent).toContain("board:")
  const route = kinds.get("chatgpt-mod:tab")?.durableRoute
  if (route === undefined) throw new Error("the plugin tab type is not registered")
  const params = { plugin: "board", panel: "board" }
  expect(route.serialize(scope, params)).toEqual({
    kind: "chatgpt-mod:tab",
    payloadVersion: 1,
    params,
  })
  act(() => {
    controller.closeTab(scope, BOARD_ID)
  })
  const restored = await act(() =>
    route.restore({
      scope,
      descriptor: { tabId: BOARD_ID, payloadVersion: 1, params },
      revealAndFocus: false,
      isDisconnected: () => false,
    }),
  )
  expect(restored).toBe(true)
  expect(tabsOf(scope).map((tab) => tab.tabId)).toEqual([BOARD_ID])
  await core.close()
})

test("plugin tabs stay out of the app's saved layouts and reopen after a restart", async () => {
  const scope = startApp()
  const first = await startCore([boardPlugin])
  await settle()
  document.querySelector<HTMLElement>('[data-chatgpt-mod-destination="board/board"]')?.click()
  await settle()
  const route = kinds.get("chatgpt-mod:tab")?.durableRoute
  expect(route?.shouldPersist?.()).toBe(false)
  await first.close()
  act(() => {
    scope.setTabs([])
  })
  const second = await startCore([boardPlugin])
  await settle()
  expect(tabsOf(scope).map((tab) => tab.tabId)).toEqual([BOARD_ID])
  act(() => {
    controller.closeTab(scope, BOARD_ID)
  })
  await settle()
  await second.close()
  const third = await startCore([boardPlugin])
  await settle()
  expect(tabsOf(scope)).toEqual([])
  await third.close()
})

test("the Tabs service lists, activates and closes the app's own tabs", async () => {
  const scope = startApp([
    { tabId: "workspace-new-tab:1", title: "Nouvel onglet", isClosable: true, tabType: {} },
    { tabId: "review", title: "Modifications", isClosable: false, tabType: {} },
  ])
  const core = await startCore([probePlugin])
  await settle()
  const tabs = tabsService()
  expect(tabs.current.get()).toEqual({
    status: "ready",
    value: {
      tabs: [
        { id: "workspace-new-tab:1", title: "Nouvel onglet", plugin: null, closable: true },
        { id: "review", title: "Modifications", plugin: null, closable: false },
      ],
      active: null,
      fullView: false,
    },
  })
  await act(() => Effect.runPromise(tabs.activate("review")))
  await settle()
  expect(tabs.current.get()).toMatchObject({ value: { active: "review" } })
  await act(() => Effect.runPromise(tabs.close("workspace-new-tab:1")))
  await settle()
  expect(tabsOf(scope).map((tab) => tab.tabId)).toEqual(["review"])
  expect(await Effect.runPromise(tabs.open("probe", "missing"))).toMatchObject({
    _tag: "Unsupported",
  })
  await core.close()
})

test("without the app's React, tabs are unsupported and plugins keep running", async () => {
  const core = await startCore([boardPlugin, probePlugin])
  expect(core.statuses.map((status) => status.state)).toEqual(["active", "active", "active"])
  expect(tabsService().current.get()).toMatchObject({ status: "unsupported" })
  expect(await Effect.runPromise(tabsService().open("board", "board"))).toMatchObject({
    _tag: "Unsupported",
  })
  await core.close()
})
