import { afterAll, afterEach, expect, test } from "bun:test"

import type * as Sdk from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

// Before React DOM loads: it decides at import time whether "input" events exist.
GlobalRegistrator.register()
const { locateSurfaces } = await import("@chatgpt-mod/codex-adapter")
const sdk = await import("@chatgpt-mod/sdk")
const { act, waitFor, within } = await import("@testing-library/react")
const { fixture, startCore } = await import("../harness.ts")
const { setFakeModules } = await import("../fixtures/fake-app-runtime.ts")
const { startApp } = await import("../tabs/app.tsx")

const { Anchors, definePanel, definePlugin, defineSetting, defineTab, mount, Panels } = sdk
const { registerPanel, registerTab, Settings, settingsSection, Slots, Tabs } = sdk

afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
  setFakeModules(null)
  localStorage.clear()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const Banner = () => <p>Bannière</p>
const notes = definePanel({ id: "notes", title: "Notes", component: () => <p>Brouillon</p> })
const board = defineTab({ id: "board", title: "Board", component: () => <p>Tableau</p> })
let panels: Sdk.Panels["Service"] | undefined
let tabs: Sdk.Tabs["Service"] | undefined
const demo = definePlugin({
  id: "demo",
  inject: [Slots, Panels, Tabs],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      panels = yield* Panels
      tabs = yield* Tabs
      yield* mount(Anchors.App.Overlay, Banner)
      yield* registerPanel(notes)
      yield* registerTab(board)
    }),
})

const service = <A,>(value: A | undefined) => {
  if (value === undefined) throw new Error("the plugin did not start")
  return value
}
const texts = (target: string) => locateSurfaces(document, target).map((node) => node.textContent)
const hidden = (target: string) => locateSurfaces(document, target).map((node) => node.hidden)

test("anchors, panels and tabs mounted for a plugin are found by their target", async () => {
  startApp()
  const core = await startCore([demo])
  try {
    expect(texts("anchor:app.overlay")).toEqual(["Bannière"])
    expect(texts("panel:demo/notes")).toEqual([])
    await act(() => Effect.runPromise(service(panels).open("demo", "notes", "side")))
    const [panel] = locateSurfaces(document, "panel:demo/notes")
    expect(panel?.getAttribute("aria-label")).toBe("Notes")
    expect(within(panel ?? document.body).getByText("Brouillon")).toBeDefined()
    expect(texts("tab:demo/board")).toEqual([])
    await act(() => Effect.runPromise(service(tabs).open("demo", "board", { fullView: true })))
    await waitFor(() => {
      expect(texts("tab:demo/board")).toEqual(["Tableau"])
    })
  } finally {
    await core.close()
  }
  expect(locateSurfaces(document, "anchor:app.overlay")).toEqual([])
  expect(locateSurfaces(document, "panel:demo/notes")).toEqual([])
})

test("every open plugin tab is found, with hidden when Codex renders it not visible, and stays after unload", async () => {
  const scope = startApp()
  const core = await startCore([demo])
  try {
    await act(() => Effect.runPromise(service(tabs).open("demo", "board", { fullView: true })))
    await act(() => Effect.runPromise(service(panels).open("demo", "notes", "tab")))
    await waitFor(() => {
      expect(texts("tab:demo/board")).toEqual(["Tableau"])
      expect(texts("tab:demo/notes")).toEqual(["Brouillon"])
    })
    expect(texts("panel:demo/notes")).toEqual([])
    // The fake app keeps the inactive tab mounted and renders it with isVisible false.
    expect(hidden("tab:demo/board")).toEqual([true])
    expect(hidden("tab:demo/notes")).toEqual([false])
    act(() => {
      scope.setVisible(false)
    })
    await waitFor(() => {
      expect(hidden("tab:demo/notes")).toEqual([true])
    })
  } finally {
    await core.close()
  }
  // Codex keeps plugin tabs open (docs/adr/0023): their content says the plugin is gone.
  await act(() => Effect.runPromise(Effect.sleep("150 millis")))
  expect(texts("tab:demo/board")).toEqual(["Contenu indisponible : demo/board n'est pas actif."])
})

test.each([
  ["an invalid target", "app.overlay"],
  ["an unknown kind", "button:app.overlay"],
  ["an anchor without instance", "anchor:composer.toolbar"],
  ["a panel of another plugin", "panel:other/notes"],
])("%s gives no element", async (_, target) => {
  startApp()
  const core = await startCore([demo])
  try {
    await act(() => Effect.runPromise(service(panels).open("demo", "notes", "side")))
    expect(locateSurfaces(document, target)).toEqual([])
  } finally {
    await core.close()
  }
})

const withSettings = definePlugin({
  id: "with-settings",
  name: "With settings",
  inject: [Slots, Settings],
  config: Schema.Struct({}),
  setup: () => settingsSection([defineSetting("greeting", Schema.String, "Bonjour")]),
})

test("a plugin's settings section is found only while its Mods page is open", async () => {
  document.body.innerHTML = await fixture("26-1201/settings.html")
  const core = await startCore([withSettings])
  try {
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-chatgpt-mod-settings-nav] button")?.click()
    })
    await waitFor(() => {
      expect(locateSurfaces(document, "section:codex-adapter")).toHaveLength(1)
    })
    expect(locateSurfaces(document, "section:with-settings")).toEqual([])
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-mod-id="with-settings"]')?.click()
    })
    await waitFor(() => {
      expect(locateSurfaces(document, "section:with-settings")).toHaveLength(1)
    })
    // The core's section stays mounted, hidden by the page's stylesheet.
    expect(locateSurfaces(document, "section:codex-adapter")).toHaveLength(1)
    const [section] = locateSurfaces(document, "section:with-settings")
    expect(section?.getAttribute("aria-label")).toBe("With settings")
    expect(section?.querySelector("#chatgpt-mod-setting-greeting")).not.toBeNull()
  } finally {
    await core.close()
  }
  expect(locateSurfaces(document, "section:with-settings")).toEqual([])
})
