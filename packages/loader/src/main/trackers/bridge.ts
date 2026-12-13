import { BridgeChannels, TrackerReply, TrackerRequest } from "@chatgpt-mod/protocol"
import { Effect, Option, Schema, Semaphore } from "effect"
import type { WebContents } from "electron"

import { type BridgeRunner, handleBridge } from "../electron/bridge.ts"
import { authorizePlugin } from "../projects/authorization.ts"
import { handleTracker } from "./tracker.ts"

export type TrackerBackend = typeof handleTracker
const strict = { onExcessProperty: "error" } as const
const decodeRequest = Schema.decodeUnknownEffect(TrackerRequest, strict)
const decodeReply = Schema.decodeUnknownEffect(TrackerReply, strict)
const unavailable = { _tag: "Error", code: "Unavailable" } as const

const trackerHandler = (configFile: string, backend: TrackerBackend) => {
  const writes = Semaphore.makeUnsafe(1)
  return (payload: unknown, sender: WebContents): Effect.Effect<TrackerReply> =>
    Effect.gen(function* () {
      const request = yield* decodeRequest(payload).pipe(
        Effect.mapError(() => "InvalidRequest" as const),
      )
      yield* authorizePlugin(configFile, sender, request.plugin)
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

export const installTrackerBridge = (file: string, run: BridgeRunner, backend = handleTracker) => {
  const tracker = trackerHandler(file, backend)
  handleBridge(BridgeChannels.tracker, (payload, sender) => run(tracker(payload, sender)))
}
