import { BridgeChannels, PANEL_QUERY, SettingsWrite, WindowOpen } from "@chatgpt-mod/protocol"
import { Effect, Schema, Semaphore } from "effect"
import type { WebContents } from "electron"

import { writeSetting } from "./config-store.ts"
import { openPanelWindow } from "./electron-window.ts"
import { broadcast, handleBridge } from "./electron.ts"
import { notifyWindow } from "./native-bridge.ts"

type Run = <A, E>(effect: Effect.Effect<A, E>) => Promise<A>

const decode = <A>(schema: Schema.ConstraintDecoder<A>) => Schema.decodeUnknownEffect(schema)

/** Page the new window loads: the app's detached window, told which panel to show. */
const panelUrl = (opener: WebContents, request: WindowOpen) => {
  const url = new URL("detached-window.html", opener.getURL())
  url.searchParams.set("initialRoute", "/detached-window")
  url.searchParams.set(PANEL_QUERY, `${request.plugin}/${request.panel}`)
  return url.href
}

/**
 * Main-process side of the renderer ↔ main bridge (docs/adr/0010): every payload is decoded
 * with its schema, config.json writes are serialized and announced to every app window.
 */
export const installBridge = (configFile: string, run: Run) => {
  const writes = Semaphore.makeUnsafe(1)
  handleBridge(BridgeChannels.settingsWrite, (payload) =>
    run(
      decode(SettingsWrite)(payload).pipe(
        Effect.tap((write) => Semaphore.withPermit(writes)(writeSetting(configFile, write))),
        Effect.tap((write) =>
          Effect.sync(() => {
            broadcast(BridgeChannels.settingsChanged, write)
          }),
        ),
        Effect.asVoid,
      ),
    ),
  )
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
