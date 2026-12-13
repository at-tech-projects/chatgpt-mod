import { TrackerError, Trackers } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { CoreBridge } from "../traffic/channel.ts"

export interface TrackerBridge extends CoreBridge {
  readonly channels: CoreBridge["channels"] & { readonly tracker?: string }
}

export const makeTrackers = (bridge: TrackerBridge | undefined): Trackers["Service"] => {
  const channel = bridge?.channels.tracker
  if (bridge === undefined || channel === undefined || channel.length === 0) {
    return Trackers.fromHost(() => Effect.fail(new TrackerError({ code: "Unsupported" })))
  }
  return Trackers.fromHost((request) =>
    Effect.tryPromise(() => bridge.invoke(channel, request)).pipe(
      Effect.timeout("30 seconds"),
      // Losing a reply cannot establish that the host did not commit the write.
      Effect.mapError(
        () => new TrackerError({ code: request._tag === "List" ? "Unavailable" : "Unconfirmed" }),
      ),
    ),
  )
}
