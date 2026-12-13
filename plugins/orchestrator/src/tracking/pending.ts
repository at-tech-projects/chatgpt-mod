import type { StorageClient, TrackerTicket } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { stale } from "../batch/store.ts"
import { cycle, projectCatalog, type Library, type Links, running } from "../project/catalog.ts"
import type { TrackingView } from "./board.ts"

const unresolved = "Une sauvegarde est en attente. Vérifiez le ticket dans Détails du projet."

// The tracker and local metadata do not share a transaction. Store the relations first.
// Interrupted saves are reviewed by the user. Never repeat a tracker write on recovery.
export const stageLinks = (
  db: StorageClient,
  view: TrackingView,
  library: Library,
  id: string,
  title: string,
  links: Links,
) =>
  Effect.gen(function* () {
    if (library.book.pending) return yield* Effect.fail(unresolved)
    const pending = { id, title, links, request: crypto.randomUUID() }
    const key = projectCatalog(view.source)
    yield* db.compareAndSet(key, library.revision, { ...library.book, pending })
    return pending.request
  })

export const finishLinks = (
  db: StorageClient,
  view: TrackingView,
  token: string,
  ticket: TrackerTicket | null,
) =>
  Effect.gen(function* () {
    const key = projectCatalog(view.source)
    const { value, revision } = yield* db.read(key)
    if (!value || value.pending?.request !== token) return yield* Effect.fail(stale)
    const { pending, ...book } = value
    const entries = [...book.entries]
    if (ticket) {
      const { id } = ticket
      if (pending.id !== "" && pending.id !== id) return yield* Effect.fail(stale)
      const problem = cycle(book, id, pending.links)
      if (problem) return yield* Effect.fail(problem)
      const at = entries.findIndex((row) => row.id === id)
      const row = { id, hidden: false, links: pending.links }
      if (at === -1) entries.push(row)
      else entries[at] = row
    }
    yield* db.compareAndSet(key, revision, { ...book, entries })
  })

export const recoverLinks = (db: StorageClient, view: TrackingView, ticket: TrackerTicket | null) =>
  Effect.gen(function* () {
    const library = view.library
    const pending = library?.book.pending
    if (!library || !pending) return yield* Effect.fail(stale)
    if (ticket && (running(library, ticket.id) || ticket.title !== pending.title))
      return yield* Effect.fail(stale)
    yield* finishLinks(db, view, pending.request, ticket)
  })
