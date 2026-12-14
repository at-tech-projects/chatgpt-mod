import {
  openTracker,
  type TrackerTicket,
  type TrackerError,
  type StorageError,
  type PluginContext,
  type Trackers,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Equal } from "effect"

import type { Reader } from "../project/catalog.ts"
import type { Board, TrackingView, TicketProgress } from "./board.ts"
import { saveTicket, archiveTicket } from "./edit-ticket.ts"
import { defaultPreferences, explain, type projectPreferences } from "./preferences.ts"
import { projectData, projectRows, type Loader } from "./project-data.ts"
import { checkTickets, ticketBases } from "./ticket-check.ts"
import type { Command, Launch, Location } from "./tracking.ts"

const empty = ({ name, projectId }: Location): TrackingView => ({
  projectId,
  project: name,
  ...defaultPreferences,
  tickets: [],
  progress: [],
  selected: null,
  protectedSession: null,
  busy: false,
  error: "",
  more: false,
  summary: "",
})

const describe = (items: readonly TicketProgress[]) => {
  const attention = items.filter((item) => item.state === "waiting" || item.state === "blocked")
  const count = (state: TicketProgress["state"]) =>
    items.filter((item) => item.state === state).length
  if (items.length === 0) return ""
  return [
    `${items.length} tickets suivis · ${count("active")} en cours · ${count("done")} terminés`,
    ...attention
      .slice(0, 8)
      .map((item) => `#${item.id} · ${item.phase} — ${item.detail.slice(0, 160)}`),
  ].join("\n")
}

// The journal can outlive the issue or its tracker. Keep stop/pause reachable without inventing a writable version.
const withMissing = (tickets: readonly TrackerTicket[], progress: readonly TicketProgress[]) => {
  const known = new Set(tickets.map((ticket) => ticket.id))
  const missing = progress.filter(
    (row) => !known.has(row.id) && row.state !== "done" && row.state !== "cancelled",
  )
  if (missing.length === 0) return tickets
  return [
    ...tickets,
    ...missing.map(({ id, originalTitle }) => ({
      id,
      title: originalTitle ?? "Ticket hors liste",
      body: "",
      state: "closed" as const,
      version: "",
    })),
  ]
}

export const stateFor = (location: Location, launch: Launch) => {
  const view = writable(empty(location))
  const patch = (change: Partial<TrackingView>) => {
    view.set({ ...view.get(), ...change })
  }
  let queued: Command | undefined
  // Requests made during another operation. Each runs in order and keeps the previous message.
  const waiting: Command[] = []
  let inBackground = false
  const begin = (work: Command, background: boolean, clear: boolean) => {
    inBackground = background
    patch({ busy: true, ...(clear ? { error: "" } : {}) })
    launch(
      Effect.gen(function* () {
        const result = yield* Effect.result(work)
        patch({
          busy: false,
          ...(result._tag === "Failure" ? { error: explain(result.failure) } : {}),
        })
        const ahead = waiting.shift()
        if (ahead) {
          begin(ahead, false, false)
          return
        }
        const next = queued
        queued = undefined
        if (next) run(next, true)
      }),
    )
  }
  const run = (work: Command, background = false) => {
    if (view.get().busy) {
      if (background) queued = work
      return
    }
    begin(work, background, !background)
  }
  const enqueue = (work: Command) => {
    if (view.get().busy) waiting.push(work)
    else begin(work, false, true)
  }
  const progress = (items: readonly TicketProgress[]) => {
    patch({
      progress: items,
      tickets: withMissing(view.get().tickets, items),
      summary: describe(items),
    })
  }
  return { view, patch, run, enqueue, progress, isBackground: () => inBackground }
}

export type State = ReturnType<typeof stateFor>
export type Prefs = Effect.Success<ReturnType<typeof projectPreferences>>

const includeTracked = (
  client: Effect.Success<ReturnType<typeof openTracker>>,
  items: Map<string, TrackerTicket>,
  { selected, progress }: TrackingView,
) =>
  Effect.gen(function* () {
    const ids = progress
      .filter((row) => row.state !== "done" && row.state !== "cancelled")
      .map((row) => row.id)
    if (selected !== null) ids.push(selected)
    const missing = [...new Set(ids)].filter((id) => !items.has(id))
    if (missing.length === 0) return
    for (const ticket of yield* client.byIds(missing)) items.set(ticket.id, ticket)
  })

const showSaved =
  ({ view, patch }: State) =>
  (ticket: TrackerTicket) => {
    patch({
      tickets: [ticket, ...view.get().tickets.filter((t) => t.id !== ticket.id)],
      selected: ticket.id,
    })
  }

const pages = (
  state: State,
  location: Location,
  library: Loader,
  check: Effect.Effect<
    Effect.Success<ReturnType<typeof openTracker>>,
    string | StorageError | TrackerError,
    PluginContext | Trackers
  >,
  keepPage: () => boolean,
) => {
  const { view, patch } = state
  let cursor: string | null = null
  return (more: boolean) =>
    Effect.gen(function* () {
      if (more && cursor === null) return
      const client = yield* check
      if (!more && keepPage()) return
      const result = yield* client.list(more ? cursor : null)
      const items = new Map((more ? view.get().tickets : []).map((ticket) => [ticket.id, ticket]))
      for (const ticket of result.tickets) items.set(ticket.id, ticket)
      const { selected } = view.get()
      if (!more && result.nextCursor !== null) yield* includeTracked(client, items, view.get())
      cursor = result.nextCursor
      yield* projectRows(client, items, location, state, library)
      const tickets = withMissing([...items.values()], view.get().progress)
      patch({
        tickets,
        more: cursor !== null,
        selected:
          selected !== null && tickets.some((item) => item.id === selected) ? selected : null,
      })
    })
}
export const dataSource = (state: State, location: Location, prefs: Prefs, reader: Reader) => {
  const { view, patch } = state
  let revision = -1

  let keepPage = false
  const check = Effect.gen(function* () {
    if ((yield* prefs.read).revision !== revision)
      return yield* Effect.fail("La source a changé. Actualisez le suivi.")
    return yield* openTracker(location.projectId, view.get().source)
  })
  const validation = check.pipe(
    Effect.map((client) =>
      checkTickets(client, prefs, revision, reader, view.get().source, location.chatId),
    ),
  )
  const bases = check.pipe(Effect.map((client) => ticketBases(client, reader, view.get().source)))
  const load = Effect.gen(function* () {
    const { revision: next, ...settings } = yield* prefs.read
    keepPage = false
    if (revision === next) return
    revision = next
    if (Equal.equals(view.get().source, settings.source)) {
      // Reloading page one could replace the ticket selected for launch.
      keepPage = state.isBackground() && view.get().tickets.some((item) => item.version !== "")
      patch(settings)
    } else {
      patch({ ...empty(location), busy: true, ...settings })
    }
  })
  const library = projectData(state, location, reader)
  const page = pages(state, location, library, check, () => keepPage)
  return {
    load,
    check,
    validation,
    bases,
    page,
    reader,
    library,
    saved: showSaved(state),
    revision: () => revision,
  }
}

export const edits = ({
  state: { run, view },
  data,
  prefs,
  changed,
}: {
  state: State
  data: ReturnType<typeof dataSource>
  prefs: Prefs
  changed: () => void
}): Pick<Board, "configure" | "create" | "update" | "archive"> => ({
  configure: (source, limit, specialists = view.get().specialists, policies) => {
    run(
      prefs
        .set(data.revision(), source, limit, specialists, policies)
        .pipe(Effect.andThen(data.load), Effect.andThen(Effect.sync(changed))),
    )
  },
  create: (title, body, links) => {
    run(saveTicket(data, view.get(), { title, body }, links, changed))
  },
  update: (ticket, links) => {
    run(saveTicket(data, view.get(), ticket, links, changed))
  },
  archive: (ticket, hidden) => {
    run(archiveTicket(data, view.get(), ticket, hidden, changed))
  },
})
