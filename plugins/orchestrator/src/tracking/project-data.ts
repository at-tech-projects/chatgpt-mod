import { Workspace, type openTracker, type TrackerTicket } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { type Reader, type SessionRow, registerSession, prerequisites } from "../project/catalog.ts"
import type { TicketProgress } from "./board.ts"
import type { State } from "./data.ts"
import type { Location } from "./tracking.ts"
export const projectData =
  ({ view, patch }: State, location: Location, reader: Reader) =>
  (known: readonly string[] = []) =>
    Effect.gen(function* () {
      const { source, progress } = view.get()
      if (location.chatId !== null && progress.length > 0)
        yield* registerSession(reader.db, source, location.chatId)
      const result = yield* reader.read(
        source,
        known.length > 0 ? known : view.get().library?.history.map((t) => t.chatId),
      )
      patch({ library: result })
      return result
    })

export type Loader = ReturnType<typeof projectData>
export const projectRows = (
  client: Effect.Success<ReturnType<typeof openTracker>>,
  items: Map<string, TrackerTicket>,
  location: Location,
  state: State,
  library: Loader,
) =>
  Effect.gen(function* () {
    const chats = location.library === true ? (yield* Workspace).chats.get() : null
    const ids =
      chats?.status === "ready"
        ? chats.value.filter((c) => c.projectId === location.projectId).map((c) => c.id)
        : []
    const { book, history } = yield* library(ids)
    if (location.library === true) state.progress(latestProgress(history, items))
    const refs = new Set([...items.keys()].flatMap((id) => prerequisites(book, id)))
    const missing = [...refs].filter((id) => !items.has(id))
    if (missing.length > 0)
      for (const ticket of yield* client.byIds(missing)) items.set(ticket.id, ticket)
  })
const latestProgress = (history: readonly SessionRow[], items: Map<string, TrackerTicket>) => {
  const byId = new Map<string, TicketProgress>()
  for (const { progress: row } of history) {
    if (row.ticketVersion !== items.get(row.id)?.version) continue
    const previous = byId.get(row.id)
    if (
      !previous ||
      row.state === "done" ||
      (row.state === "active" && previous.state === "blocked")
    )
      byId.set(row.id, row)
  }
  return [...byId.values()]
}
