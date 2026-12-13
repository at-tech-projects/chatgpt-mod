import { AppServerError } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { BuildProfile } from "../profiles.ts"
import type { Traffic } from "./channel.ts"

/**
 * Answers a server request (approval) in the app's place with the page's own sender: the main
 * process forwards the response to the app-server, which then notifies serverRequest/resolved
 * and the app drops the request from its state (docs/adr/0018).
 */
export const makeRespond =
  (view: Window, profile: BuildProfile): Traffic["respond"] =>
  (id, threadId, result) =>
    Effect.gen(function* () {
      const method = "server response"
      const send = profile.traffic.sender(view)
      if (send === null) {
        return yield* new AppServerError({ method, message: "this Codex build has no sender" })
      }
      const message = profile.traffic.response({ id, threadId, result })
      yield* Effect.tryPromise({
        try: () => send(message),
        catch: (cause) => new AppServerError({ method, message: String(cause) }),
      })
    })
