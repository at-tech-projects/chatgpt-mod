import type { openTracker, TrackerTicket } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { stale } from "./batch-journal.ts"
import { explain, type projectPreferences } from "./preferences.ts"

type Client = Effect.Success<ReturnType<typeof openTracker>>
type Preferences = Effect.Success<ReturnType<typeof projectPreferences>>
type Version = Pick<TrackerTicket, "id" | "version">
export type TicketCheck = (tickets: readonly Version[]) => Effect.Effect<void, string>

// A stored approval only applies to the source and version the operator actually saw.
export const checkTickets = (client: Client, prefs: Preferences, revision: number): TicketCheck => {
  const unchanged = Effect.gen(function* () {
    if ((yield* prefs.read).revision !== revision)
      return yield* Effect.fail("La source a changé. Actualisez le suivi.")
  })
  return (tickets) =>
    Effect.gen(function* () {
      yield* unchanged
      const latest = yield* client.byIds(tickets.map((ticket) => ticket.id))
      const versions = new Map(
        latest
          .filter((ticket) => ticket.state === "open")
          .map((ticket) => [ticket.id, ticket.version]),
      )
      if (tickets.some((item) => versions.get(item.id) !== item.version))
        return yield* Effect.fail(stale)
      yield* unchanged
    }).pipe(Effect.mapError(explain))
}
