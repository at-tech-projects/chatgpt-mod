import type { WindowAction, WindowState, WindowTarget } from "@chatgpt-mod/protocol"
import { BrowserWindow, type Rectangle, type WebContents } from "electron"

import { openWindow, type WindowRequest } from "./electron.ts"

/**
 * Windows a page can drive (docs/adr/0021): its own, and the plugin panel windows the core
 * opened ("<plugin>/<panel>"). A watched window reports each state change once.
 */

type Notify = (window: BrowserWindow, key: string | undefined, state: WindowState | null) => void

const panels = new Map<string, BrowserWindow>()
const panelSizes = new Map<string, Pick<WindowRequest, "width" | "height">>()
const watched = new WeakSet<BrowserWindow>()

const livePanel = (key: string) => {
  const window = panels.get(key)
  return window === undefined || window.isDestroyed() ? undefined : window
}

const keyOf = (window: BrowserWindow) =>
  [...panels.entries()].find(([, panel]) => panel === window)?.[0]

export const targetWindow = (sender: WebContents, target: WindowTarget) =>
  target === "self" ? (BrowserWindow.fromWebContents(sender) ?? undefined) : livePanel(target)

export const stateOf = (window: BrowserWindow): WindowState => ({
  focused: window.isFocused(),
  minimized: window.isMinimized(),
  maximized: window.isMaximized(),
  fullScreen: window.isFullScreen(),
  alwaysOnTop: window.isAlwaysOnTop(),
  bounds: window.getBounds(),
})

const restore = (window: BrowserWindow) => {
  if (window.isFullScreen()) window.setFullScreen(false)
  else if (window.isMinimized()) window.restore()
  else if (window.isMaximized()) window.unmaximize()
}

const toggleMaximize = (window: BrowserWindow) => {
  if (window.isMaximized()) window.unmaximize()
  else window.maximize()
}

const focus = (window: BrowserWindow) => {
  if (window.isMinimized()) window.restore()
  window.focus()
}

const setBounds = (window: BrowserWindow, bounds: Partial<Rectangle>) => {
  const sizing = bounds.width !== undefined || bounds.height !== undefined
  if (sizing && window.isMaximized() && !window.isFullScreen()) window.unmaximize()
  window.setBounds(bounds)
}

export const applyAction = (window: BrowserWindow, action: WindowAction) => {
  switch (action.type) {
    case "minimize":
      window.minimize()
      break
    case "maximize":
      window.maximize()
      break
    case "restore":
      restore(window)
      break
    case "toggle-maximize":
      toggleMaximize(window)
      break
    case "focus":
      focus(window)
      break
    case "close":
      window.close()
      break
    case "set-full-screen":
      window.setFullScreen(action.value)
      break
    case "set-always-on-top":
      window.setAlwaysOnTop(action.value)
      break
    case "set-bounds":
      setBounds(window, action.bounds)
      break
  }
}

/** Reports every state change of a window (and its closing) through notify, once. */
export const watchWindow = (window: BrowserWindow, notify: Notify) => {
  if (watched.has(window)) return
  watched.add(window)
  const send = () => {
    if (!window.isDestroyed()) notify(window, keyOf(window), stateOf(window))
  }
  window.on("focus", send)
  window.on("blur", send)
  window.on("maximize", send)
  window.on("unmaximize", send)
  window.on("minimize", send)
  window.on("restore", send)
  window.on("enter-full-screen", send)
  window.on("leave-full-screen", send)
  window.on("always-on-top-changed", send)
  window.on("resized", send)
  window.on("moved", send)
  window.once("closed", () => {
    notify(window, keyOf(window), null)
  })
}

/** Opens the window of a plugin panel, or brings back the one already open. */
export const openPanelWindow = (
  opener: WebContents,
  key: string,
  request: WindowRequest,
  notify: Notify,
) => {
  const open = livePanel(key)
  if (open !== undefined) {
    applyAction(open, { type: "focus" })
    return Promise.resolve()
  }
  const { window, loaded } = openWindow(opener, { ...request, ...panelSizes.get(key) })
  panels.set(key, window)
  watchWindow(window, notify)
  window.on("resized", () => {
    if (
      window.isDestroyed() ||
      window.isMaximized() ||
      window.isFullScreen() ||
      window.isMinimized()
    )
      return
    const { width, height } = window.getNormalBounds()
    panelSizes.set(key, { width, height })
  })
  window.once("closed", () => {
    if (panels.get(key) === window) panels.delete(key)
  })
  return loaded
}
