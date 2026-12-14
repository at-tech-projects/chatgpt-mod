import { openStorage, type StorageClient, type TrackerTicket } from "@chatgpt-mod/sdk"
import { Effect, Equal } from "effect"

import { stale } from "../batch/store.ts"
import { blank, meta } from "../project/catalog.ts"
import type { TrackingView } from "../tracking/board.ts"
import { conversionConfirmed } from "../tracking/checkpoint.ts"
import type { dataSource, State } from "../tracking/data.ts"
import { persistTicket } from "../tracking/edit-ticket.ts"
import { engaged, linksFor, parentTicket, planError, remaining } from "./plan.ts"
import {
  refinementStore,
  type RefinementEdit,
  type RefinementState,
  replacePart,
  started,
} from "./state.ts"

type Data = ReturnType<typeof dataSource>
interface Context {
  board: State
  data: Data
  changed: () => void
  db: StorageClient
  view: TrackingView
}
interface Sheet {
  value: RefinementState
  revision: number
}

const uncertain =
  "Écriture non confirmée. Vérifiez la source et les liens avant de reprendre la fiche."

const record = ({ db, view }: Context, revision: number, value: RefinementState) =>
  db
    .compareAndSet(refinementStore(view.source), revision, value)
    .pipe(Effect.map((next) => ({ value, revision: next })))

const checkTarget = ({ data, view }: Context, state: RefinementState, edit?: RefinementEdit) =>
  Effect.gen(function* () {
    const target = state.target
    const input = edit?.input
    if (input && "id" in input) {
      if (target?.id !== input.id || target.version !== input.version)
        return yield* Effect.fail(stale)
      if (engaged(view, input.id))
        return yield* Effect.fail("Arrêtez le travail avant de modifier le périmètre.")
      if (Equal.equals(input, parentTicket(state, view)))
        return yield* Effect.fail("La proposition ne modifie pas le ticket.")
    }
    if (!target) return
    const current = parentTicket(state, view)
    const [remote] = yield* (yield* data.check).byIds([target.id])
    if (!current || !Equal.equals(remote, current)) return yield* Effect.fail(stale)
  })

// Journal the intention before crossing the tracker boundary. A lost reply or failed
// final checkpoint leaves an explicit review, even for the first ticket without links.
const write = (ctx: Context, sheet: Sheet, edit: RefinementEdit, index?: number) =>
  Effect.gen(function* () {
    const { value, revision } = sheet
    const pending =
      index === undefined
        ? { ...value, pendingTitle: edit.input.title }
        : replacePart(value, index, { pending: true })
    const saved = yield* record(ctx, revision, pending)
    const attempt = { pending: false }
    const view = ctx.board.view.get()
    const result = yield* Effect.result(
      persistTicket(ctx.data, view, edit.input, edit.links, ctx.changed, (flag) => {
        attempt.pending = flag
      }),
    )
    if (result._tag === "Failure") {
      if (attempt.pending) return yield* Effect.fail(uncertain)
      yield* record(ctx, saved.revision, value)
      return yield* Effect.fail(result.failure)
    }
    const ticket = result.success
    if (!matches(ticket, edit, value)) return yield* Effect.fail(uncertain)
    const next =
      index === undefined
        ? value
        : replacePart(value, index, { createdId: ticket.id, confirmedLinks: edit.links ?? blank })
    const complete = index === undefined || !next.parts.some(remaining)
    const confirmed = complete ? conversion(next, ticket, index) : next
    const stored = yield* record(ctx, saved.revision, confirmed).pipe(
      Effect.mapError(() => uncertain),
    )
    if (complete && confirmed.conversion)
      conversionConfirmed(
        ctx.board,
        view.source,
        confirmed.conversion.ticketIds,
        confirmed.conversion.id,
      )
    return stored
  })

const matches = (ticket: TrackerTicket, edit: RefinementEdit, value: RefinementState) =>
  ticket.title === edit.input.title &&
  ticket.body === edit.input.body &&
  !value.parts.some((p) => p.createdId === ticket.id)

const conversion = (value: RefinementState, ticket: TrackerTicket, index?: number) => ({
  ...value,
  conversion: {
    id: crypto.randomUUID(),
    ticketIds: index === undefined ? [ticket.id] : value.parts.flatMap((p) => p.createdId ?? []),
  },
})

const unchanged = (
  p: RefinementState["parts"][number],
  row: ReturnType<typeof meta>,
  saved?: TrackerTicket,
) =>
  saved?.title === p.title.trim() &&
  saved.body === p.body &&
  saved.state === "open" &&
  row?.hidden !== true &&
  Equal.equals(row?.links ?? blank, p.confirmedLinks)

const verifyPartial = (ctx: Context, state: RefinementState) =>
  Effect.gen(function* () {
    const ids = state.parts.flatMap((p) => p.createdId ?? [])
    if (ids.length === 0) return
    const tickets = yield* (yield* ctx.data.check).byIds(ids)
    const book = ctx.view.library?.book
    if (!book || tickets.length !== ids.length) return yield* Effect.fail(stale)
    for (const p of state.parts) {
      if (p.createdId === null) continue
      const row = meta(book, p.createdId)
      const saved = tickets.find((t) => t.id === p.createdId)
      if (!unchanged(p, row, saved))
        return yield* Effect.fail(
          "Vérifiez les tickets déjà créés et leurs liens avant de reprendre.",
        )
    }
  })

const convert = (ctx: Context, revision: number, edit?: RefinementEdit) =>
  Effect.gen(function* () {
    const { view, db } = ctx
    const saved = yield* db.read(refinementStore(view.source))
    const value = saved.value
    if (saved.revision !== revision)
      return yield* Effect.fail("Fiche modifiée. Conservez votre brouillon et rouvrez la fiche.")
    if (!value || value.paused || view.library?.book.pending) return yield* Effect.fail(stale)
    const problem = planError(value)
    if (problem) return yield* Effect.fail(problem)
    yield* checkTarget(ctx, value, edit)
    let sheet = { value, revision }
    if (edit) return yield* saveOne(ctx, sheet, edit)
    yield* verifyPartial(ctx, value)
    for (const [i, part] of value.parts.entries()) {
      if (!remaining(part)) continue
      const input = { title: part.title.trim(), body: part.body }
      sheet = yield* write(ctx, sheet, { input, links: linksFor(sheet.value, i) }, i)
    }
  })

const saveOne = (ctx: Context, sheet: Sheet, edit: RefinementEdit) =>
  Effect.gen(function* () {
    const { value } = sheet
    if (started(value) || value.conversion) return yield* Effect.fail(stale)
    const links =
      value.target && !("id" in edit.input) ? related(edit, value.target.id) : edit.links
    yield* write(ctx, sheet, { ...edit, links })
  })

const related = (edit: RefinementEdit, id: string) => {
  const links = edit.links ?? blank
  return { ...links, related: [...new Set([...links.related, id])] }
}

export const refinementControls = (state: State, data: Data, changed: () => void) => ({
  createRefinement(revision: number, edit?: RefinementEdit) {
    const view = state.view.get()
    const chatId = view.protectedSession?.chatId
    if (chatId === undefined) return
    state.run(
      openStorage({ projectId: view.projectId, chatId }).pipe(
        Effect.flatMap((db) => convert({ board: state, view, db, data, changed }, revision, edit)),
      ),
    )
  },
})
