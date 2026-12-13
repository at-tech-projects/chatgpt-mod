import { Effect } from "effect"

import { type TrackerError, Trackers, type TrackerTicket } from "../../persistence/trackers.ts"

interface Entry {
  readonly requestId: string
  readonly title: string
  readonly body: string
  ticket: TrackerTicket
}

const list = (entries: readonly Entry[], cursor: string | null, size: number) => {
  const start = cursor === null ? 0 : entries.findIndex(({ ticket }) => ticket.id === cursor) + 1
  if (cursor !== null && start === 0) return { _tag: "Error", code: "InvalidRequest" }
  const tickets = entries.slice(start, start + size).map(({ ticket }) => ticket)
  const nextCursor = start + size < entries.length ? tickets.at(-1)?.id : null
  return { _tag: "Page", tickets, nextCursor }
}

/** Reuse across test hosts to simulate a restart or concurrent editors. */
export const fakeTrackers = (
  options: {
    readonly pageSize?: number
    readonly failure?: () => TrackerError["code"] | undefined
  } = {},
): Trackers["Service"] => {
  const scopes = new Map<string, Entry[]>()
  const size = options.pageSize ?? 50
  if (!Number.isInteger(size) || size < 1 || size > 100)
    throw new RangeError("Tracker page size must be an integer from 1 to 100")
  // IDs start at 1 in every scope. A version must not authorize an edit in another scope.
  let revision = 0
  return Trackers.fromHost((request) =>
    Effect.sync(() => {
      const code = options.failure?.()
      if (code !== undefined) return { _tag: "Error", code }
      const { plugin, projectId, source } = request
      const repo = source.kind === "github" ? source.repo.toLowerCase() : null
      const key = JSON.stringify([plugin, projectId, source.kind, repo])
      const entries = scopes.get(key) ?? []
      if (request._tag === "List") return list(entries, request.cursor, size)
      const { title, body } = request
      if (request._tag === "Create") {
        const { requestId } = request
        const existing = entries.find((entry) => entry.requestId === requestId)
        if (existing !== undefined) {
          return existing.title === title && existing.body === body
            ? { _tag: "Saved", ticket: existing.ticket }
            : { _tag: "Error", code: "Conflict" }
        }
        const id = String(entries.length + 1)
        const ticket = { id, title, body, state: "open", version: String(++revision) } as const
        entries.push({ requestId, title, body, ticket })
        scopes.set(key, entries)
        return { _tag: "Saved", ticket }
      }
      const { id, state, version } = request
      const entry = entries.find(({ ticket }) => ticket.id === id)
      if (entry?.ticket.version !== version) return { _tag: "Error", code: "Conflict" }
      entry.ticket = { id, title, body, state, version: String(++revision) }
      return { _tag: "Saved", ticket: entry.ticket }
    }),
  )
}
