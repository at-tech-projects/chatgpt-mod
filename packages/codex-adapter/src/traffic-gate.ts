import { AppServerError } from "@chatgpt-mod/sdk"
import { Effect, Option } from "effect"

import type { BuildProfile } from "./profiles.ts"
import { decodeIncoming, type Gate, type Traffic } from "./traffic.ts"

/**
 * Holds server requests before the app sees them (docs/adr/0018). The app replays each message
 * from its main process as a "message" event on the window and listens without capture; a
 * capture listener on the window runs first, stops the event while plugins decide, then either
 * drops it (the core answered) or dispatches the same message again for the app.
 */
export const makeGate =
  (view: Window, hostId: string): Traffic["gate"] =>
  (gate: Gate) => {
    const replayed = new WeakSet<Event>()
    const replay = (event: MessageEvent) => {
      const data: unknown = event.data
      const copy = new MessageEvent("message", { data, origin: event.origin, source: view })
      replayed.add(copy)
      view.dispatchEvent(copy)
    }
    const capture = (event: MessageEvent) => {
      if (replayed.has(event) || event.source !== view) return
      const message = Option.getOrUndefined(decodeIncoming(event.data))
      if (message?.type !== "mcp-request" || message.hostId !== hostId) return
      const held = gate(message.request)
      if (held === undefined) return
      event.stopImmediatePropagation()
      held.then(
        (answered) => {
          if (!answered) replay(event)
          return answered
        },
        () => {
          replay(event)
          return false
        },
      )
    }
    return Effect.acquireRelease(
      Effect.sync(() => {
        view.addEventListener("message", capture, { capture: true })
      }),
      () =>
        Effect.sync(() => {
          view.removeEventListener("message", capture, { capture: true })
        }),
    )
  }

/** Sends the profile's response message for a server request with the page's own sender. */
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
