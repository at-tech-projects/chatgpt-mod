import { Storage, StorageError } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { CoreBridge } from "../traffic/channel.ts"

/** No cache, boot snapshot, broadcast or fallback to page storage for private documents. */
export const makeStorage = (bridge: CoreBridge | undefined): Storage["Service"] => {
  const channel = bridge?.channels.storage
  if (bridge === undefined || channel === undefined || channel.length === 0) {
    return Storage.fromHost(() => Effect.fail(new StorageError({ code: "Unsupported" })))
  }
  return Storage.fromHost((payload) =>
    Effect.tryPromise(() => bridge.invoke(channel, payload)).pipe(
      Effect.timeout("10 seconds"),
      Effect.mapError(() => new StorageError({ code: "Unavailable" })),
    ),
  )
}
