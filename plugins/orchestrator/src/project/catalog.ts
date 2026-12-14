import {
  defineStore,
  openStorage,
  trackerSourceKey,
  type TrackerSource,
  type TrackerTicket,
  type StorageClient,
  type PluginContext,
  type Storage,
} from "@chatgpt-mod/sdk"
import { Effect, Schema, Equal } from "effect"

import { loadBatch, stale, explain } from "../batch/store.ts"
import { progress } from "../progress/ticket.ts"
import type { TicketProgress } from "../tracking/board.ts"

const asset = Schema.Struct({
  name: Schema.NonEmptyString,
  data: Schema.String.check(
    Schema.isPattern(
      /^data:(?:image\/(?:png|jpeg|gif|webp)|application\/octet-stream);base64,[A-Za-z0-9+/]+=*$/u,
    ),
    Schema.isMaxLength(1048576),
  ),
})
export const Links = Schema.Struct({
  parent: Schema.NullOr(Schema.NonEmptyString),
  dependencies: Schema.Array(Schema.NonEmptyString),
  related: Schema.Array(Schema.NonEmptyString),
  files: Schema.Array(asset),
})
export type Links = typeof Links.Type
export const blank: Links = { parent: null, dependencies: [], related: [], files: [] }
const entry = Schema.Struct({ id: Schema.NonEmptyString, links: Links, hidden: Schema.Boolean })
const claim = Schema.Struct({
  id: Schema.NonEmptyString,
  version: Schema.NonEmptyString,
  chatId: Schema.NonEmptyString,
})
const pending = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  request: Schema.NonEmptyString,
  links: Links,
})
const catalog = Schema.Struct({
  pending: Schema.optionalKey(pending),
  entries: Schema.Array(entry),
  claims: Schema.Array(claim),
  sessions: Schema.Array(Schema.NonEmptyString),
})
export type Catalog = typeof catalog.Type
export const emptyCatalog: Catalog = { entries: [], claims: [], sessions: [] }
export type SessionRow = { chatId: string; progress: TicketProgress }
export type Library = { book: Catalog; revision: number; history: readonly SessionRow[] }
export const meta = (book: Catalog, id: string) => book.entries.find((row) => row.id === id)
export const projectCatalog = (source: TrackerSource) =>
  defineStore("project/" + trackerSourceKey(source), 1, catalog)

export const cycle = (book: Catalog, id: string, links: Links) => {
  for (const kind of ["parent", "dependencies"] as const) {
    const stack = [id]
    const seen = new Set<string>()
    while (stack.length > 0) {
      const key = stack.pop()
      if (key === undefined || seen.has(key)) continue
      seen.add(key)
      const row = key === id ? links : meta(book, key)?.links
      if (!row) continue
      const next = kind === "parent" ? (row.parent === null ? [] : [row.parent]) : row.dependencies
      if (next.includes(id))
        return kind === "parent"
          ? "Ce parent est déjà un descendant de ce ticket."
          : "Dépendance circulaire. Retirez le lien qui revient à ce ticket."
      stack.push(...next)
    }
  }
  return ""
}

export const prerequisites = (book: Catalog, id: string) => {
  const deps = new Set<string>()
  const queue = [...(meta(book, id)?.links.dependencies ?? [])]
  while (queue.length > 0) {
    const dep = queue.pop()
    if (dep === undefined || deps.has(dep)) continue
    deps.add(dep)
    queue.push(...(meta(book, dep)?.links.dependencies ?? []))
  }
  return [...deps]
}

const completedRow = (history: readonly SessionRow[], ticket: TrackerTicket) =>
  history.find(
    ({ progress: p }) =>
      p.id === ticket.id &&
      p.ticketVersion === ticket.version &&
      p.state === "done" &&
      p.steps.some((s) => s.label === "Revue" && s.state === "done") &&
      p.steps.every((s) => s.state === "done"),
  )

export const complete = (history: readonly SessionRow[], ticket: TrackerTicket) =>
  completedRow(history, ticket) !== undefined

/** The revision approved by the review of a completed ticket, possibly from another session. */
export const reviewedRevisionOf = (history: readonly SessionRow[], ticket: TrackerTicket) => {
  const row = completedRow(history, ticket)
  const version = row?.progress.steps.find((s) => s.label === "Revue")?.proof?.version
  return version !== undefined && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(version)
    ? version
    : undefined
}

export const unmet = (library: Library, tickets: readonly TrackerTicket[], id: string) => {
  const byId = new Map(tickets.map((t) => [t.id, t]))
  return prerequisites(library.book, id).filter((dep) => {
    const item = byId.get(dep)
    return !item || item.version === "" || !complete(library.history, item)
  })
}

const sessionHistory = (projectId: string, source: TrackerSource, chatIds: readonly string[]) =>
  Effect.forEach([...new Set(chatIds)], (chatId) =>
    Effect.gen(function* () {
      const db = yield* openStorage({ projectId, chatId })
      const journal = yield* loadBatch(db, trackerSourceKey(source), Effect.void)
      return journal.current().map((row) => ({ chatId, progress: progress(row) }))
    }),
  ).pipe(
    Effect.map((rows) => rows.flat()),
    Effect.mapError(explain),
  )

const readLibrary = (
  projectId: string,
  db: StorageClient,
  source: TrackerSource,
  known: readonly string[] = [],
) =>
  Effect.gen(function* () {
    const { revision, value: book = emptyCatalog } = yield* db.read(projectCatalog(source))
    const history = yield* sessionHistory(projectId, source, [...book.sessions, ...known])
    return { book, history, revision } satisfies Library
  })

export const projectReader = (projectId: string) =>
  Effect.gen(function* () {
    const db = yield* openStorage({ projectId, chatId: null })
    const context = yield* Effect.context<Storage | PluginContext>()
    const knownIds = new Set<string>()
    return {
      db,
      read: (source: TrackerSource, known?: readonly string[]) =>
        readLibrary(projectId, db, source, known ?? [...knownIds]).pipe(
          Effect.tap((result) =>
            Effect.sync(() => {
              for (const r of result.history) knownIds.add(r.chatId)
            }),
          ),
          Effect.provideContext(context),
        ),
    }
  })
export type Reader = Effect.Success<ReturnType<typeof projectReader>>

export const running = (library: Library, id: string) =>
  library.history.some(
    (row) => row.progress.id === id && !["done", "cancelled"].includes(row.progress.state),
  )

export const saveLinks = (
  db: StorageClient,
  source: TrackerSource,
  library: Library,
  id: string,
  links: Links,
  hidden: boolean,
) =>
  Effect.gen(function* () {
    const { book, revision } = library
    if (book.pending) return yield* Effect.fail("Une sauvegarde des liens est en attente.")
    const previous = meta(book, id)
    if (Equal.equals(links, previous?.links ?? blank) && hidden === (previous?.hidden ?? false))
      return revision
    const problem = cycle(book, id, links)
    if (problem) return yield* Effect.fail(problem)
    if (running(library, id))
      return yield* Effect.fail(
        "Arrêtez le travail avant de modifier les relations ou de retirer ce ticket.",
      )
    const entries = [...book.entries.filter((row) => row.id !== id), { id, links, hidden }]
    return yield* db.compareAndSet(projectCatalog(source), revision, { ...book, entries })
  })

export const registerSession = (db: StorageClient, source: TrackerSource, chatId: string) =>
  Effect.gen(function* () {
    const key = projectCatalog(source)
    const { value = emptyCatalog, revision } = yield* db.read(key)
    if (value.sessions.includes(chatId)) return
    yield* db.compareAndSet(key, revision, { ...value, sessions: [...value.sessions, chatId] })
  })

export const availableAgain = (library: Library, id: string, version: string) => {
  const owner = library.book.claims.find((row) => row.id === id)
  if (!owner) return false
  return library.history.some(
    (row) =>
      row.chatId === owner.chatId &&
      row.progress.id === id &&
      (row.progress.state === "cancelled" ||
        (row.progress.state === "done" && owner.version !== version)),
  )
}

export const claimTickets = (
  db: StorageClient,
  source: TrackerSource,
  chatId: string,
  library: Library,
  tickets: readonly Pick<TrackerTicket, "id" | "version">[],
) =>
  Effect.gen(function* () {
    const { book, revision } = library
    const renewed = new Set(
      tickets.filter((t) => availableAgain(library, t.id, t.version)).map((t) => t.id),
    )
    const claims = book.claims.filter((c) => !renewed.has(c.id))
    for (const { id, version } of tickets) {
      const owner = claims.find((row) => row.id === id)
      if (owner?.chatId === chatId && owner.version === version) continue
      if (owner || running(library, id)) return yield* Effect.fail(stale)
      claims.push({ id, version, chatId })
    }
    if (renewed.size > 0 || claims.length !== book.claims.length)
      yield* db.compareAndSet(projectCatalog(source), revision, {
        ...book,
        claims,
        sessions: [...new Set([...book.sessions, chatId])],
      })
  })
