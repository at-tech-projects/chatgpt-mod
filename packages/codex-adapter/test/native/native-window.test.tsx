import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  addShortcut,
  Anchors,
  AppWindow,
  definePanel,
  definePlugin,
  mount,
  Shortcuts,
  Slots,
  type Support,
  useWindowControls,
  useWindowState,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fakeBridge, fixture, startCore } from "../harness.ts"

let codex = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  codex = await fixture("codex-26.1201.html")
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

/** The window's top strip on 26.1201: the application menu bar in a drag region. */
const CAPTION =
  '<div id="caption"><div role="menubar"><button role="menuitem" id="application-menu-trigger-file-menu">Fichier</button></div></div>'

const STATE = {
  focused: true,
  minimized: false,
  maximized: false,
  fullScreen: false,
  alwaysOnTop: false,
  bounds: { x: 10, y: 20, width: 800, height: 600 },
}

const Notes = definePanel({ id: "notes", title: "Notes", component: () => null })

const Chord = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  code: Schema.optionalKey(Schema.String),
  ctrl: Schema.Boolean,
  alt: Schema.Boolean,
  shift: Schema.Boolean,
  meta: Schema.Boolean,
})
const Shortcuts_ = Schema.decodeUnknownSync(Schema.Struct({ shortcuts: Schema.Array(Chord) }))
const Query = Schema.decodeUnknownSync(Schema.Struct({ window: Schema.String }))
const pinButton = () => document.querySelector<HTMLElement>("#caption button:not([role])")

const Pin = () => {
  const state = useWindowState()
  const panel = useWindowState(Notes)
  const { setAlwaysOnTop } = useWindowControls()
  if (state.status !== "ready" || panel.status !== "ready") return <i>{state.status}</i>
  return (
    <button type="button" onClick={() => void setAlwaysOnTop(true)}>
      {`top:${String(state.value?.alwaysOnTop)} panel:${panel.value === null ? "closed" : "open"}`}
    </button>
  )
}

const pinPlugin = definePlugin({
  id: "pin",
  inject: [Slots, AppWindow],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Window.CaptionBar, Pin),
})

test("the caption bar anchor sits at the end of the window strip and does not drag", async () => {
  document.body.innerHTML = CAPTION + codex
  const { close } = await startCore([pinPlugin])
  try {
    const host = document.querySelector<HTMLElement>("#caption > :last-child")
    expect(host?.dataset["chatgptModAnchor"]).toBe("window.caption-bar")
    expect(host?.getAttribute("style")).toContain("-webkit-app-region:no-drag")
    expect(host?.textContent).toBe("unsupported")
  } finally {
    await close()
  }
})

test("window state is read, changed by a declared action and kept current by main events", async () => {
  document.body.innerHTML = CAPTION + codex
  const bridge = fakeBridge({
    "window-state": (payload) => (Query(payload).window === "self" ? STATE : null),
    "window-control": () => ({ ...STATE, alwaysOnTop: true }),
  })
  const { close } = await startCore([pinPlugin], { bridge: bridge.bridge })
  try {
    await waitFor(() => {
      expect(pinButton()?.textContent).toBe("top:false panel:closed")
    })
    expect(bridge.invoked.map((call) => call.payload)).toContainEqual({ window: "pin/notes" })
    await act(async () => {
      pinButton()?.click()
      await Promise.resolve()
    })
    expect(bridge.invoked.at(-1)).toEqual({
      channel: "window-control",
      payload: { window: "self", action: { type: "set-always-on-top", value: true } },
    })
    await waitFor(() => {
      expect(pinButton()?.textContent).toBe("top:true panel:closed")
    })
    act(() => {
      bridge.emit("window-changed", { window: "pin/notes", state: STATE })
      bridge.emit("window-changed", { window: "self", state: { ...STATE, alwaysOnTop: false } })
    })
    expect(pinButton()?.textContent).toBe("top:false panel:open")
  } finally {
    await close()
  }
})

const shortcutPlugin = (pressed: Array<string>, support: Array<Support>) =>
  definePlugin({
    id: "keys",
    inject: [Shortcuts],
    config: Schema.Struct({}),
    setup: () =>
      Effect.forEach(["Mod+Shift+K", "ctrl+shift+k", "Mod+Hyper+K"], (keys) =>
        addShortcut({ keys, onPress: () => void pressed.push(keys) }).pipe(
          Effect.tap((result) => Effect.sync(() => support.push(result))),
        ),
      ),
  })

test("window shortcuts are matched by the main process; taken or unreadable keys are refused", async () => {
  document.body.innerHTML = codex
  const bridge = fakeBridge()
  const pressed: Array<string> = []
  const support: Array<Support> = []
  const { close } = await startCore([shortcutPlugin(pressed, support)], { bridge: bridge.bridge })
  try {
    expect(support.map((result) => result._tag)).toEqual([
      "Supported",
      "Unsupported",
      "Unsupported",
    ])
    const sets = bridge.invoked.filter((call) => call.channel === "shortcuts-set")
    const [chord] = Shortcuts_(sets.at(-1)?.payload).shortcuts
    expect(chord).toMatchObject({ key: "k", code: "KeyK", ctrl: true, shift: true, alt: false })
    bridge.emit("shortcut-pressed", { id: chord?.id })
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "KeyK", ctrlKey: true, shiftKey: true }),
    )
    expect(pressed).toEqual(["Mod+Shift+K"])
  } finally {
    await close()
  }
  expect(Shortcuts_(bridge.invoked.at(-1)?.payload).shortcuts).toEqual([])
})

test("without the preload, window shortcuts are caught by the page", async () => {
  document.body.innerHTML = codex
  const pressed: Array<string> = []
  const { close } = await startCore([shortcutPlugin(pressed, [])])
  try {
    const init = { key: "K", code: "KeyK", ctrlKey: true, shiftKey: true, cancelable: true }
    const event = new KeyboardEvent("keydown", init)
    window.dispatchEvent(event)
    expect(pressed).toEqual(["Mod+Shift+K"])
    expect(event.defaultPrevented).toBe(true)
  } finally {
    await close()
  }
})
