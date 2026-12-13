import {
  BridgeChannels,
  PANEL_QUERY,
  SettingsWrite,
  TrackerReply,
  TrackerRequest,
  WindowOpen,
} from "@chatgpt-mod/protocol"
import { Effect, Option, Schema, Semaphore } from "effect"
import type { WebContents } from "electron"

import { writeSetting } from "./config-store.ts"
import { openPanelWindow } from "./electron-window.ts"
import { broadcast, handleBridge } from "./electron.ts"
import { notifyWindow } from "./native-bridge.ts"
import { authorizedConfig, type WorktreeBackend, installWorktreeBridge } from "./project-bridge.ts"
import { makeStorageHandler } from "./storage.ts"
import { handleTracker } from "./tracker.ts"

type Run = <A, E>(effect: Effect.Effect<A, E>) => Promise<A>

const decode = <A>(schema: Schema.ConstraintDecoder<A>) => Schema.decodeUnknownEffect(schema)

const strict = { onExcessProperty: "error" } as const
const decodeRequest = Schema.decodeUnknownEffect(TrackerRequest, strict)
const decodeReply = Schema.decodeUnknownEffect(TrackerReply, strict)
const unavailable = { _tag: "Error", code: "Unavailable" } as const

const trackerHandler = (configFile: string, backend: typeof handleTracker) => {
  const writes = Semaphore.makeUnsafe(1)
  return (payload: unknown, sender: WebContents): Effect.Effect<TrackerReply> =>
    Effect.gen(function* () {
      const request = yield* decodeRequest(payload).pipe(
        Effect.mapError(() => "InvalidRequest" as const),
      )
      yield* authorizedConfig(configFile, sender, request.plugin)
      const read = request._tag === "List"
      const execute = Effect.suspend(() => backend(configFile, request)).pipe(
        Effect.flatMap(decodeReply),
        Effect.catchCause(() =>
          Effect.succeed(read ? unavailable : ({ _tag: "Error", code: "Unconfirmed" } as const)),
        ),
      )
      if (read) return yield* execute
      // One mutation across windows. Never queue a write that might outlive its caller.
      const result = yield* execute.pipe(Effect.uninterruptible, writes.withPermitsIfAvailable(1))
      return Option.getOrElse(result, () => unavailable)
    }).pipe(
      Effect.catch((code) => Effect.succeed({ _tag: "Error", code } as const)),
      Effect.catchDefect(() => Effect.succeed(unavailable)),
    )
}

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
export const installBridge = (
  configFile: string,
  run: Run,
  backend = handleTracker,
  worktrees?: WorktreeBackend,
) => {
  const tracker = trackerHandler(configFile, backend)
  handleBridge(BridgeChannels.tracker, (payload, sender) => run(tracker(payload, sender)))
  const storage = makeStorageHandler(configFile)
  handleBridge(BridgeChannels.storage, (payload) => run(storage(payload)))
  const writes = Semaphore.makeUnsafe(1)
  installWorktreeBridge(configFile, writes, run, worktrees)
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
