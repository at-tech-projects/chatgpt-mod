import { type ModelReply, reply } from "./reply.ts"
import type { ModelRequest } from "./request.ts"
import type { Respond } from "./server.ts"

/** Règle de script. `reply` est une réponse fixe ou une fonction de la requête. */
interface Rule {
  readonly when: (request: ModelRequest) => boolean
  readonly reply: ModelReply | Respond
}

const noMatch = reply.reject(400, "No scripted rule matches this request")

/**
 * Compose des règles en une fonction `Respond`. La première règle dont `when` est vrai répond.
 * Une dernière règle `{ when: () => true, reply }` sert de repli. Sans correspondance, la
 * requête reçoit une erreur 400 qui fait échouer le tour.
 */
export const rules =
  (...entries: ReadonlyArray<Rule>): Respond =>
  (request) => {
    const chosen = entries.find((entry) => entry.when(request))?.reply ?? noMatch
    return typeof chosen === "function" ? chosen(request) : chosen
  }
