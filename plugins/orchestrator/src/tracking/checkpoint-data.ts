import { defineStore, openTracker, type StorageClient, TrackerSource } from "@chatgpt-mod/sdk"
import { Effect, Equal, Schema } from "effect"

import { blank, type Catalog, emptyCatalog, meta, projectCatalog } from "../project/catalog.ts"
import { RefinementState, refinementStore, started } from "../refinement/state.ts"
import type { TrackingView } from "./board.ts"
import { projectPreferences } from "./preferences.ts"

const mission = Schema.Struct({
  id: Schema.String,
  attempt: Schema.Natural,
  state: Schema.String,
  jobId: Schema.optionalKey(Schema.String),
})
const reference = Schema.Struct({
  id: Schema.NonEmptyString,
  title: Schema.String,
  version: Schema.NonEmptyString,
  state: Schema.String,
})
const relation = Schema.Struct({
  id: Schema.String,
  links: Schema.Struct({
    parent: Schema.NullOr(Schema.String),
    dependencies: Schema.Array(Schema.String),
    related: Schema.Array(Schema.String),
  }),
})

const checkpoint = defineStore(
  "context-checkpoint",
  1,
  Schema.Struct({
    turnId: Schema.String,
    summary: Schema.String,
    tickets: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        phase: Schema.String,
        state: Schema.String,
        agent: Schema.NullOr(Schema.String),
        revision: Schema.optionalKey(Schema.Natural),
        jobId: Schema.optionalKey(Schema.String),
        ticketVersion: Schema.optionalKey(Schema.String),
        missions: Schema.optionalKey(Schema.Array(mission)),
      }),
    ),
    // Previous checkpoints contained only the monitored missions.
    context: Schema.optionalKey(
      Schema.Struct({
        source: TrackerSource,
        selected: Schema.NullOr(Schema.String),
        references: Schema.Array(reference),
        relations: Schema.Array(relation),
        catalogRevision: Schema.Natural,
        refinementRevision: Schema.Natural,
        refinement: Schema.NullOr(RefinementState),
      }),
    ),
  }),
)

export interface Conversion {
  readonly id: string
  readonly ticketIds: readonly string[]
}

const confirmedParts = (sheet: RefinementState, book: Catalog) => {
  const ids: string[] = []
  for (const part of sheet.parts) {
    if (part.createdId === null) {
      if (part.selected) return false
      continue
    }
    const row = meta(book, part.createdId)
    if (row?.hidden === true || !Equal.equals(row?.links ?? blank, part.confirmedLinks))
      return false
    ids.push(part.createdId)
  }
  return Equal.equals(ids, sheet.conversion?.ticketIds)
}

const complete = (sheet: RefinementState | null, book: Catalog, expected?: Conversion) => {
  if (!sheet) return !expected
  if (sheet.pendingTitle !== null || sheet.parts.some((part) => part.pending)) return false
  if (started(sheet) && !sheet.conversion) return false
  if (expected && started(sheet) && !confirmedParts(sheet, book)) return false
  return !expected || Equal.equals(expected, sheet.conversion)
}

const references = (view: TrackingView, sheet: RefinementState | null) =>
  Effect.gen(function* () {
    const tickets = new Map(view.tickets.filter((t) => t.version !== "").map((t) => [t.id, t]))
    const tracked = new Set(view.progress.map((row) => row.id))
    const unlaunched = [...tickets.keys()].filter((id) => !tracked.has(id))
    const ids = [...new Set([...unlaunched, ...(sheet?.conversion?.ticketIds ?? [])])]
    if (ids.length > 0) {
      const tracker = yield* openTracker(view.projectId, view.source)
      const confirmed = yield* tracker.byIds(ids)
      if (confirmed.length !== ids.length) return yield* Effect.fail("missing ticket")
      for (const ticket of confirmed) {
        const previous = tickets.get(ticket.id)
        if (previous && !Equal.equals(previous, ticket)) return yield* Effect.fail("stale ticket")
        tickets.set(ticket.id, ticket)
      }
    }
    return [...tickets.values()]
  })

const contextFor = (
  view: TrackingView,
  storage: StorageClient,
  project: StorageClient,
  expected?: Conversion,
) =>
  Effect.gen(function* () {
    const { source, projectId, selected } = view
    const prefs = yield* (yield* projectPreferences(projectId)).read
    if (!Equal.equals(prefs.source, source) || prefs.compaction !== view.compaction)
      return yield* Effect.fail("stale preferences")
    const { value: book = emptyCatalog, revision: catalogRevision } = yield* project.read(
      projectCatalog(source),
    )
    const { value, revision: refinementRevision } = yield* storage.read(refinementStore(source))
    const refinement = value ?? null
    if (book.pending || !complete(refinement, book, expected))
      return yield* Effect.fail("pending conversion")
    return {
      source,
      selected,
      catalogRevision,
      refinementRevision,
      refinement,
      references: yield* references(view, refinement),
      relations: book.entries,
    }
  })

export const saveCheckpoint = (
  view: TrackingView,
  storage: StorageClient,
  project: StorageClient,
  turnId: string,
  expected?: Conversion,
) =>
  Effect.gen(function* () {
    // Drop ticket bodies, attachment data and unrelated journal fields before writing.
    const snapshot = yield* Schema.decodeEffect(checkpoint.schema)({
      turnId,
      summary: view.summary,
      tickets: view.progress,
      context: yield* contextFor(view, storage, project, expected),
    })
    const revision = yield* storage.transaction(checkpoint, () => snapshot)
    const stored = yield* storage.read(checkpoint)
    if (stored.revision !== revision || !Equal.equals(stored.value, snapshot))
      return yield* Effect.fail("unconfirmed checkpoint")
    const current = yield* Schema.decodeEffect(checkpoint.schema)({
      ...snapshot,
      context: yield* contextFor(view, storage, project, expected),
    })
    if (!Equal.equals(current, snapshot)) return yield* Effect.fail("changed checkpoint inputs")
  })
