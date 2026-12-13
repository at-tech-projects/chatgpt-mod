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

import { setFakeModules } from "../fixtures/fake-app-runtime.ts"
import { startCore } from "../harness.ts"
import { kinds, startApp } from "./app.tsx"
import { ACTIVE, type AppTab, controller, tabsOf } from "./controller.ts"
import { nativeSplit, simulatePaneResize } from "./split.ts"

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
  setup: () =>
    Effect.gen(function* () {
      yield* registerTab(BoardTab)
      yield* registerTab(defineTab({ id: "list", title: "List", component: () => null }))
    }),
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

test("a delayed layout change never applies to the next chat", async () => {
  const scope = startApp()
  const core = await startCore([boardPlugin, probePlugin])
  try {
    const tabs = tabsService()
    await act(async () => {
      const opening = Effect.runPromise(tabs.open("board", "board", { fullView: true }))
      expect(scope.get(ACTIVE)).toMatchObject({ tabId: BOARD_ID })
      scope.value.routeConversationId = "B"
      await opening
    })
    expect(layout()).toBe("split")
  } finally {
    await core.close()
  }
})

test("a hidden plugin tab stays open but is active only once revealed again", async () => {
  const scope = startApp()
  const core = await startCore([boardPlugin, probePlugin], { appVersion: "26.1209.22210" })
  try {
    const tabs = tabsService()
    const reveal = () =>
      act(() => Effect.runPromise(tabs.open("board", "board", { fullView: false })))
    await reveal()
    await settle()
    expect(tabs.current.get()).toMatchObject({ value: { active: "board/board" } })
    act(() => {
      scope.setVisible(false)
    })
    await settle()
    expect(scope.get(ACTIVE)).toMatchObject({ tabId: BOARD_ID })
    expect(tabs.current.get()).toMatchObject({
      value: { active: null, tabs: [{ id: "board/board" }] },
    })
    await reveal()
    await settle()
    expect(scope.visible()).toBe(true)
    expect(tabs.current.get()).toMatchObject({
      value: { active: "board/board", tabs: [{ id: "board/board" }] },
    })
  } finally {
    await core.close()
  }
})

for (const mask of ["aria-hidden", "zero width"]) {
  test(`26.1209 tracks a selected tab when the native pane toggles ${mask}`, async () => {
    const scope = startApp()
    const core = await startCore([boardPlugin, probePlugin], { appVersion: "26.1209.22210" })
    try {
      const tabs = tabsService()
      await act(() => Effect.runPromise(tabs.open("board", "board", { fullView: false })))
      await settle()
      const pane = document.querySelector<HTMLElement>(`[data-tab="${BOARD_ID}"]`)
      if (!pane) throw new Error("Missing native pane")
      const selected = scope.get(ACTIVE)
      expect(selected).toMatchObject({ tabId: BOARD_ID })
      const check = (active: string | null) => {
        expect(scope.get(ACTIVE)).toBe(selected)
        expect(scope.visible()).toBe(true)
        expect(tabs.current.get()).toMatchObject({
          value: { active, fullView: false, tabs: [{ id: "board/board" }] },
        })
      }
      check("board/board")
      // Only the native wrapper changes. No atom notification or new content props.
      if (mask === "aria-hidden") pane.setAttribute("aria-hidden", "true")
      else pane.style.cssText = "width: 0px; overflow: hidden"
      await settle()
      check(null)
      if (mask === "aria-hidden") pane.removeAttribute("aria-hidden")
      else pane.style.width = "493.5px"
      await settle()
      check("board/board")
    } finally {
      await core.close()
    }
  })
}

test("26.1209 follows the end of a pane resize and releases its observers", async () => {
  using simulation = simulatePaneResize()
  startApp()
  const core = await startCore([boardPlugin, probePlugin], { appVersion: "26.1209.22210" })
  try {
    const tabs = tabsService()
    await act(() => Effect.runPromise(tabs.open("board", "board")))
    await settle()
    const pane = document.querySelector<HTMLElement>(`[data-tab="${BOARD_ID}"]`)
    const resize = pane && simulation.observers.get(pane)
    if (!pane || !resize) throw new Error("Missing pane resize observer")
    const setWidth = (width: number) => {
      act(() => {
        pane.style.cssText = `overflow: clip; width: ${width}px`
        resize()
      })
    }
    setWidth(0)
    expect(tabs.current.get()).toMatchObject({ value: { active: null } })
    setWidth(320)
    expect(tabs.current.get()).toMatchObject({ value: { active: "board/board" } })
  } finally {
    await core.close()
  }
  expect(simulation.observers.size).toBe(0)
})

test("26.1209 keeps the same split across plugin tabs, New Tab and back", async () => {
  const scope = startApp()
  localStorage.setItem("chatgpt-mod:tab-width:board/list", "580")
  const core = await startCore([boardPlugin, probePlugin], { appVersion: "26.1209.22210" })
  try {
    const tabs = tabsService()
    await act(() => Effect.runPromise(tabs.open("board", "board")))
    await act(() => Effect.runPromise(tabs.open("board", "list", { focus: false })))
    const split = await nativeSplit(scope)
    split.check(BOARD_ID)
    await split.select("chatgpt-mod:board/list")
    await split.select(BOARD_ID)
    act(() => {
      controller.openTab(scope, {}, { id: "new", title: "New Tab", revealAndFocus: true })
    })
    split.check("new")
    await act(() => Effect.runPromise(tabs.activate("board/board")))
    split.check(BOARD_ID)
    await act(() => Effect.runPromise(tabs.activate("board/list")))
    split.check("chatgpt-mod:board/list")
    expect(layout()).toBe("split")
  } finally {
    await core.close()
  }
})

test("26.1209 leaves manual resizing to the native split and preserves old preferences", async () => {
  const review = { tabId: "review", title: "Changes", isClosable: true, tabType: {} }
  const scope = startApp([review])
  const key = "chatgpt-mod:tab-width:board/board"
  localStorage.setItem(key, "520")
  // The host keeps the original registry entry across core reloads.
  kinds.set("chatgpt-mod:tab", {
    kind: "chatgpt-mod:tab",
    paneWidth: () => ({ initialWidth: () => 520 }),
  })
  const core = await startCore([boardPlugin, probePlugin], { appVersion: "26.1209.22210" })
  try {
    const tabs = tabsService()
    await act(() => Effect.runPromise(tabs.open("board", "board")))
    const split = await nativeSplit(scope)
    const { grip } = split
    expect(layout()).toBe("split")
    grip.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowLeft", bubbles: true }))
    await settle()
    expect(localStorage.getItem(key)).toBe("520")
    split.resize(460)
    grip.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))
    await settle()
    expect(localStorage.getItem(key)).toBe("520")
    await split.select("review")
    expect(tabsOf(scope)[0]).toBe(review)
    expect(review.tabType).toEqual({})
    await split.select(BOARD_ID)
    split.resize(320, 640)
    await split.select("review")
    await split.select(BOARD_ID)
    split.resize(460)
    split.check(BOARD_ID)
    await act(() => Effect.runPromise(tabs.open("board", "board", { fullView: true })))
    expect(layout()).toBe("full")
    await act(() => Effect.runPromise(tabs.open("board", "board", { fullView: false })))
    expect(layout()).toBe("split")
    split.check(BOARD_ID)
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
