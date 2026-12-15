import { type ModelReply, reply } from "./reply.ts"
import type { ModelRequest } from "./request.ts"
import type { Respond } from "./server.ts"

/** A script rule. `reply` is a fixed reply or a function of the request. */
interface Rule {
  readonly when: (request: ModelRequest) => boolean
  readonly reply: ModelReply | Respond
}

const noMatch = reply.reject(400, "No scripted rule matches this request")

/**
 * Composes rules into a `Respond` function. The first rule whose `when` is true answers. A last
 * rule `{ when: () => true, reply }` acts as a fallback. Without a match, the request gets a 400
 * error that fails the turn.
 */
export const rules =
  (...entries: ReadonlyArray<Rule>): Respond =>
  (request) => {
    const chosen = entries.find((entry) => entry.when(request))?.reply ?? noMatch
    return typeof chosen === "function" ? chosen(request) : chosen
  }
