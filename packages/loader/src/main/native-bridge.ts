import {
  BridgeChannels,
  ContextMenuPrepare,
  type ContextMenuSelect,
  type NativeInfo,
  type ShortcutPressed,
  ShortcutsSet,
  WindowControl,
  WindowQuery,
  type WindowState,
  type WindowStateChanged,
} from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"
import { BrowserWindow, type WebContents } from "electron"

import { installMenuHooks, menuHooked, menuStats, prepareMenu } from "./electron-menu.ts"
import { installShortcutHooks, setShortcuts, shortcutsObserved } from "./electron-shortcuts.ts"
import { applyAction, stateOf, targetWindow, watchWindow } from "./electron-window.ts"
import { broadcast, handleBridge } from "./electron.ts"

type Run = <A, E>(effect: Effect.Effect<A, E>) => Promise<A>

const decode = <A>(schema: Schema.ConstraintDecoder<A>) => Schema.decodeUnknownEffect(schema)

const send = (contents: WebContents, channel: string, payload: unknown) => {
  if (!contents.isDestroyed()) contents.send(channel, payload)
}

/** A window's page hears about itself as "self"; every page hears about a panel by its key. */
export const notifyWindow = (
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

const windowHandlers = (run: Run) => {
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

/**
 * Main-process side of the native capabilities (docs/adr/0020, docs/adr/0021): every request is
 * decoded with its schema; nothing else than these declared actions reaches Electron.
 */
export const installNativeBridge = (run: Run) => {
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
