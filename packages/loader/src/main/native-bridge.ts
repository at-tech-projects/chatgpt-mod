import {
  BridgeChannels,
  ContextMenuPrepare,
  type ContextMenuSelect,
  type NativeInfo,
  PANEL_QUERY,
  type ShortcutPressed,
  ShortcutsSet,
  WindowControl,
  WindowOpen,
  WindowQuery,
  type WindowState,
  type WindowStateChanged,
} from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"
import { BrowserWindow, type WebContents } from "electron"

import { installMenuHooks, menuHooked, menuStats, prepareMenu } from "./electron-menu.ts"
import { installShortcutHooks, setShortcuts, shortcutsObserved } from "./electron-shortcuts.ts"
import {
  applyAction,
  openPanelWindow,
  stateOf,
  targetWindow,
  watchWindow,
} from "./electron-window.ts"
import { type BridgeRunner, broadcast, handleBridge } from "./electron.ts"

const decode = <A>(schema: Schema.ConstraintDecoder<A>) => Schema.decodeUnknownEffect(schema)

const send = (contents: WebContents, channel: string, payload: unknown) => {
  if (!contents.isDestroyed()) contents.send(channel, payload)
}

/** A window's page hears about itself as "self"; every page hears about a panel by its key. */
const notifyWindow = (
  window: BrowserWindow,
  key: string | undefined,
  state: WindowState | null,
) => {
  const self: WindowStateChanged = { window: "self", state }
  if (!window.isDestroyed()) {
    send(window.webContents, BridgeChannels.windowStateChanged, self)
  }
  if (key === undefined) return
  const panel: WindowStateChanged = { window: key, state }
  broadcast(BridgeChannels.windowStateChanged, panel)
}

const windowHandlers = (run: BridgeRunner) => {
  handleBridge(BridgeChannels.windowState, (payload, sender) =>
    run(
      decode(WindowQuery)(payload).pipe(
        Effect.map((query) => {
          const window = targetWindow(sender, query.window)
          if (window === undefined) return null
          watchWindow(window, notifyWindow)
          return stateOf(window)
        }),
      ),
    ),
  )
  handleBridge(BridgeChannels.windowControl, (payload, sender) =>
    run(
      decode(WindowControl)(payload).pipe(
        Effect.map((request) => {
          const window = targetWindow(sender, request.window)
          if (window === undefined) return null
          watchWindow(window, notifyWindow)
          applyAction(window, request.action)
          return window.isDestroyed() ? null : stateOf(window)
        }),
      ),
    ),
  )
}

/** Page the new window loads: the app's detached window, told which panel to show. */
const panelUrl = (opener: WebContents, request: WindowOpen) => {
  const url = new URL("detached-window.html", opener.getURL())
  url.searchParams.set("initialRoute", "/detached-window")
  url.searchParams.set(PANEL_QUERY, `${request.plugin}/${request.panel}`)
  return url.href
}

export const installPanelBridge = (run: BridgeRunner) => {
  handleBridge(BridgeChannels.windowOpen, (payload, sender) =>
    run(
      decode(WindowOpen)(payload).pipe(
        Effect.flatMap((request) =>
          Effect.tryPromise(() =>
            openPanelWindow(
              sender,
              `${request.plugin}/${request.panel}`,
              {
                url: panelUrl(sender, request),
                title: request.title,
                width: request.width ?? 960,
                height: request.height ?? 720,
              },
              notifyWindow,
            ),
          ),
        ),
        Effect.asVoid,
      ),
    ),
  )
}

/**
 * Main-process side of the native capabilities (docs/adr/0020, docs/adr/0021): every request is
 * decoded with its schema; nothing else than these declared actions reaches Electron.
 */
export const installNativeBridge = (run: BridgeRunner) => {
  installMenuHooks((contents, id) => {
    const selected: ContextMenuSelect = { id }
    send(contents, BridgeChannels.contextMenuSelect, selected)
  })
  installShortcutHooks((contents, id) => {
    const pressed: ShortcutPressed = { id }
    send(contents, BridgeChannels.shortcutPressed, pressed)
  })
  handleBridge(BridgeChannels.contextMenuPrepare, (payload, sender) =>
    run(
      decode(ContextMenuPrepare)(payload).pipe(
        Effect.flatMap((request) =>
          Effect.sync(() => {
            prepareMenu(sender, request.items)
          }),
        ),
      ),
    ),
  )
  handleBridge(BridgeChannels.shortcutsSet, (payload, sender) =>
    run(
      decode(ShortcutsSet)(payload).pipe(
        Effect.flatMap((request) =>
          Effect.sync(() => {
            setShortcuts(sender, request.shortcuts)
          }),
        ),
      ),
    ),
  )
  handleBridge(BridgeChannels.nativeInfo, (_payload, sender) => {
    const info: NativeInfo = {
      menuHook: menuHooked(),
      window: BrowserWindow.fromWebContents(sender) !== null,
      shortcuts: shortcutsObserved(sender),
      menus: menuStats(),
    }
    return Promise.resolve(info)
  })
  windowHandlers(run)
}
