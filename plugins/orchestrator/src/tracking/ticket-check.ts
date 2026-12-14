import type { openTracker, TrackerSource, TrackerTicket } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { stale } from "../batch/store.ts"
import {
  type Library,
  emptyCatalog,
  availableAgain,
  claimTickets,
  meta,
  prerequisites,
  projectCatalog,
  type Reader,
  reviewedRevisionOf,
  unmet,
} from "../project/catalog.ts"
import { explain, type projectPreferences } from "./preferences.ts"

type Client = Effect.Success<ReturnType<typeof openTracker>>
type Preferences = Effect.Success<ReturnType<typeof projectPreferences>>
type Version = Pick<TrackerTicket, "id" | "version">
export type TicketCheck = (
  tickets: readonly Version[],
  mode?: "reserve" | "settle",
) => Effect.Effect<void, string>
/** Reviewed revisions that the first checkout of a ticket must contain. */
export type TicketBases = (ticket: Pick<Version, "id">) => Effect.Effect<readonly string[], string>

// The host accepts 16 revisions. Transitive prerequisites are included in case an older
// ticket started before its own prerequisites were merged.
const maxBases = 16

const verify = (
  tickets: readonly Version[],
  latest: readonly TrackerTicket[],
  library: Library,
  chatId: string | null,
) =>
  Effect.gen(function* () {
    const { book } = library
    const versions = new Map(latest.filter((t) => t.state === "open").map((t) => [t.id, t.version]))
    for (const ticket of tickets) {
      if (versions.get(ticket.id) !== ticket.version) return yield* Effect.fail(stale)
      if (meta(book, ticket.id)?.hidden === true)
        return yield* Effect.fail("Ce ticket a été retiré du suivi.")
      const owner = book.claims.find((row) => row.id === ticket.id)
      if (owner && owner.chatId !== chatId && !availableAgain(library, ticket.id, ticket.version))
        return yield* Effect.fail("Ce ticket est déjà attribué à une autre session.")
      const blockers = unmet(library, latest, ticket.id)
      if (blockers.length > 0) {
        const label = latest.find((t) => t.id === blockers[0])?.title ?? "ticket indisponible"
        return yield* Effect.fail("Prérequis non terminé ou non vérifié · " + label)
      }
    }
  })
// Read through pagination. Neither a visible row nor a closed issue proves delivery.
export const checkTickets = (
  client: Client,
  prefs: Preferences,
  revision: number,
  reader: Reader,
  source: TrackerSource,
  chatId: string | null,
): TicketCheck => {
  const unchanged = Effect.gen(function* () {
    if ((yield* prefs.read).revision !== revision)
      return yield* Effect.fail("La source a changé. Actualisez le suivi.")
  })
  return (tickets, mode) =>
    Effect.gen(function* () {
      yield* unchanged
      const { value: book = emptyCatalog, revision: current } = yield* reader.db.read(
        projectCatalog(source),
      )
      const linked = tickets.some((t) => (meta(book, t.id)?.links.dependencies.length ?? 0) > 0)
      if (mode === "settle" && !linked) return
      if (book.pending)
        return yield* Effect.fail("Vérifiez la sauvegarde en attente dans Détails du projet.")
      const library =
        linked ||
        mode === "reserve" ||
        book.claims.some((c) => c.chatId !== chatId && tickets.some((t) => t.id === c.id))
          ? yield* reader.read(source)
          : { book, revision: current, history: [] }
      if (library.revision !== current) return yield* Effect.fail(stale)
      const ids = tickets.flatMap((t) => [t.id, ...prerequisites(book, t.id)])
      const latest = yield* client.byIds([...new Set(ids)])
      yield* verify(tickets, latest, library, chatId)
      yield* unchanged
      if ((yield* reader.db.read(projectCatalog(source))).revision !== library.revision)
        return yield* Effect.fail(stale)
      if (mode === "reserve" && chatId !== null)
        yield* claimTickets(reader.db, source, chatId, library, tickets)
    }).pipe(Effect.mapError(explain))
}

export const ticketBases =
  (client: Client, reader: Reader, source: TrackerSource): TicketBases =>
  (ticket) =>
    Effect.gen(function* () {
      const { value: book = emptyCatalog } = yield* reader.db.read(projectCatalog(source))
      const deps = prerequisites(book, ticket.id)
      if (deps.length === 0) return []
      const library = yield* reader.read(source)
      const latest = yield* client.byIds(deps)
      const revisions = new Set<string>()
      for (const id of deps) {
        const item = latest.find((t) => t.id === id)
        const revision = item && reviewedRevisionOf(library.history, item)
        if (revision === undefined)
          return yield* Effect.fail(
            "Révision revue introuvable pour le prérequis · " +
              (item?.title ?? "ticket indisponible"),
          )
        revisions.add(revision)
      }
      if (revisions.size > maxBases)
        return yield* Effect.fail(
          "Plus de 16 prérequis à réunir. Intégrez-en une partie dans la branche de départ, puis relancez.",
        )
      return [...revisions]
    }).pipe(Effect.mapError(explain))
