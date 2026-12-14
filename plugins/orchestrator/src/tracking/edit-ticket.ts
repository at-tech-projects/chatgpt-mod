import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Effect, Equal } from "effect"

import { stale } from "../batch/store.ts"
import {
  blank,
  cycle,
  type Library,
  type Links,
  meta,
  running,
  saveLinks,
} from "../project/catalog.ts"
import type { TrackingView } from "./board.ts"
import type { dataSource } from "./data.ts"
import { stageLinks, finishLinks } from "./pending.ts"

type Data = ReturnType<typeof dataSource>
const fresh = (data: Data, view: TrackingView) =>
  Effect.gen(function* () {
    const current = yield* data.reader.read(view.source)
    if (current.revision !== view.library?.revision) return yield* Effect.fail(stale)
    return current
  })

export const archiveTicket = (
  data: Data,
  view: TrackingView,
  ticket: TrackerTicket,
  hidden: boolean,
  changed: () => void,
) =>
  Effect.gen(function* () {
    yield* data.check
    const library = yield* fresh(data, view)
    const links = meta(library.book, ticket.id)?.links ?? blank
    yield* saveLinks(data.reader.db, view.source, library, ticket.id, links, hidden)
    yield* data.library()
    changed()
  })

const references = (next: Links) => [
  ...new Set([
    ...next.dependencies,
    ...next.related,
    ...(next.parent === null ? [] : [next.parent]),
  ]),
]

const validate = (library: Library, id: string, links?: Links) =>
  Effect.gen(function* () {
    if (library.book.pending)
      return yield* Effect.fail("Vérifiez la sauvegarde en attente dans Détails du projet.")
    const previous = meta(library.book, id)
    const next = links ?? previous?.links ?? blank
    const issue = cycle(library.book, id, next)
    if (issue) return yield* Effect.fail(issue)
    if (previous?.hidden === true)
      return yield* Effect.fail("Restaurez le ticket avant de le modifier.")
    const same = Equal.equals(previous?.links ?? blank, next)
    if (!same && running(library, id))
      return yield* Effect.fail("Arrêtez le travail avant de modifier les relations.")
    const refs = references(next)
    return { next, same, refs }
  })
type Input = TrackerTicket | { title: string; body: string }
const write = (client: Effect.Success<Data["check"]>, input: Input, old?: TrackerTicket) => {
  if (!("id" in input)) return client.create({ ...input, requestId: crypto.randomUUID() })
  return Equal.equals(input, old) ? Effect.succeed(input) : client.update(input)
}

export const persistTicket = (
  data: Data,
  view: TrackingView,
  input: TrackerTicket | { title: string; body: string },
  links: Links | undefined,
  changed: () => void,
  pending?: (uncertain: boolean) => void,
) =>
  Effect.gen(function* () {
    const client = yield* data.check
    const id = "id" in input ? input.id : ""
    const library = yield* fresh(data, view)
    const { next, same, refs } = yield* validate(library, id, links)
    if (refs.length > 0 && (yield* client.byIds(refs)).length !== refs.length)
      return yield* Effect.fail("Un ticket lié est introuvable. Actualisez le projet.")
    const old = view.tickets.find((t) => t.id === id)
    const token = same
      ? null
      : yield* stageLinks(data.reader.db, view, library, id, input.title, next)
    pending?.(true)
    const result = yield* Effect.result(write(client, input, old))
    if (result._tag === "Failure") {
      if (result.failure.code !== "Unconfirmed") pending?.(false)
      if (token !== null && result.failure.code !== "Unconfirmed")
        yield* finishLinks(data.reader.db, view, token, null)
      yield* data.library()
      return yield* result.failure
    }
    const ticket = result.success
    data.saved(ticket)
    if (token !== null)
      yield* finishLinks(data.reader.db, view, token, ticket).pipe(
        Effect.mapError(
          () =>
            "Écriture non confirmée. Ouvrez Détails du projet pour vérifier les liens avant de continuer.",
        ),
      )
    yield* data.library()
    changed()
    return ticket
  })

export const saveTicket = (...args: Parameters<typeof persistTicket>) =>
  persistTicket(...args).pipe(Effect.asVoid)
