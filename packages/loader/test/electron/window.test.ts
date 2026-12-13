import { expect, mock, test } from "bun:test"
import { EventEmitter } from "node:events"

import { BridgeChannels } from "@chatgpt-mod/protocol"
import { Effect } from "effect"
import type { BrowserWindowConstructorOptions, Rectangle } from "electron"

type Handler = (event: unknown, payload: unknown) => Promise<unknown>
const handlers = new Map<string, Handler>()
const updates: unknown[] = []
const sender = {
  getURL: () => "app://-/index.html",
  isDestroyed: () => false,
  send: (_channel: string, payload: unknown) => updates.push(payload),
}

// Electron delivers positional arguments through EventEmitter.
// oxlint-disable-next-line unicorn/prefer-event-target
class FakeWindow extends EventEmitter {
  static fromWebContents = () => main
  readonly webContents = sender
  bounds: Rectangle = { x: 10, y: 20, width: 1280, height: 820 }
  maximized = false
  fullScreen = false
  isMaximized = () => this.maximized
  isFullScreen = () => this.fullScreen
  isAlwaysOnTop = () => false
  isFocused = () => true
  isMinimized = () => false
  isDestroyed = () => false
  getBounds = () => this.bounds
  getNormalBounds = () => this.bounds
  unmaximize = () => {
    this.maximized = false
  }
  setBounds = (bounds: Partial<Rectangle>) => {
    if (!this.maximized) this.bounds = { ...this.bounds, ...bounds }
  }
  setMenuBarVisibility = mock()
  loadURL = () => Promise.resolve()
  readonly options: BrowserWindowConstructorOptions
  constructor(options: BrowserWindowConstructorOptions) {
    super()
    this.options = options
    windows.push(this)
  }
}

const windows: FakeWindow[] = []
const main = new FakeWindow({})
const area = { x: -900, y: 30, width: 900, height: 680 }
await mock.module("electron", () => ({
  app: { on: mock() },
  ipcMain: { handle: (name: string, handler: Handler) => handlers.set(name, handler) },
  BrowserWindow: FakeWindow,
  screen: { getDisplayMatching: () => ({ workArea: area }) },
  Menu: { prototype: {} },
  MenuItem: {},
  nativeImage: {},
  webContents: { getAllWebContents: () => [] },
}))
const { installBridge } = await import("../../src/main/bridge.ts")
const { installNativeBridge } = await import("../../src/main/electron/native.ts")
installBridge("unused", Effect.runPromise)
installNativeBridge(Effect.runPromise)

const invoke = (channel: string, payload: unknown) => {
  const handler = handlers.get(channel)
  if (handler === undefined) throw new Error(`Missing handler for ${channel}`)
  return handler({ sender, senderFrame: { url: sender.getURL(), parent: null } }, payload)
}

test("the self bridge resizes a maximized main window and observes native resizing once", async () => {
  main.maximized = true
  const resize = (width: number) =>
    invoke(BridgeChannels.windowControl, {
      window: "self",
      action: { type: "set-bounds", bounds: { width } },
    })
  expect(
    await resize(99999).then(
      () => false,
      () => true,
    ),
  ).toBe(true)
  expect(main.maximized).toBe(true)
  await invoke(BridgeChannels.windowControl, {
    window: "self",
    action: { type: "set-bounds", bounds: { x: 30 } },
  })
  expect(main.maximized).toBe(true)
  expect(await resize(1100)).toMatchObject({
    maximized: false,
    bounds: { x: 10, y: 20, width: 1100, height: 820 },
  })
  await invoke(BridgeChannels.windowState, { window: "self" })
  const previous = updates.length
  main.setBounds({ height: 720 })
  main.emit("resized")
  expect(updates.length).toBe(previous + 1)
  expect(updates.at(-1)).toMatchObject({
    window: "self",
    state: { bounds: { width: 1100, height: 720 } },
  })
})

const open = async (panel: string) => {
  await invoke(BridgeChannels.windowOpen, { plugin: "demo", panel, title: panel })
  const window = windows.at(-1)
  if (window === undefined || window === main) throw new Error("Missing panel window")
  return window
}

test("detached frames fit the opener's display and remember only the last normal size per panel", async () => {
  const panel = await open("notes")
  expect(panel.options).toMatchObject({
    resizable: true,
    minWidth: 320,
    minHeight: 240,
    ...area,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  panel.setBounds({ width: 510, height: 400 })
  panel.emit("resized")
  panel.maximized = true
  panel.bounds = area
  panel.emit("resized")
  panel.emit("closed")
  expect((await open("notes")).options).toMatchObject({ x: -705, y: 170, width: 510, height: 400 })
  expect((await open("other")).options).toMatchObject(area)
})
