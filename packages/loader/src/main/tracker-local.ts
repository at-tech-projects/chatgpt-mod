import { randomBytes } from "node:crypto"

import { type TrackerRequest, TrackerTicket } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import { digest } from "./persistence/digest.ts"
import { corrupt } from "./tracker-files.ts"

const localId = /^[a-f0-9]{32}$/u
const Hex = Schema.String.check(Schema.isPattern(localId))
const Row = Schema.Struct({
  id: Hex,
  title: TrackerTicket.fields.title,
  state: TrackerTicket.fields.state,
  body: TrackerTicket.fields.body,
  revision: Hex,
  initial: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u)),
})
export type Row = typeof Row.Type
export const decodeRow = Schema.decodeUnknownEffect(Row)
export const pageSize = 50

export type Mutation = Exclude<TrackerRequest, { _tag: "List" }>

export const localKey = (request: TrackerRequest) => {
  if (request._tag === "Create") {
    const { plugin, projectId, source, requestId } = request
    return digest(plugin, projectId, source.kind, requestId).slice(0, 32)
  }
  const key = request._tag === "List" ? request.cursor : request.id
  return key === null || localId.test(key) ? (key ?? "") : undefined
}

// Hash the contents as well as the revision so a hand edit invalidates an old version.
export const ticket = ({ id, title, body, state, revision, initial }: Row): TrackerTicket => ({
  id,
  title,
  body,
  state,
  version: digest(id, title, body, state, revision, initial),
})

export const page = (rows: readonly Row[], hasMore: boolean) => {
  const tickets = rows.map(ticket)
  const nextCursor = hasMore ? (tickets.at(-1)?.id ?? null) : null
  return { _tag: "Page", tickets, nextCursor } as const
}

export const plan = (request: Mutation, id: string, row: Row | undefined) =>
  Effect.gen(function* () {
    const { title, body } = request
    if (row !== undefined && row.id !== id) return yield* Effect.fail(corrupt())
    if (request._tag === "Create" && row !== undefined) {
      if (row.initial !== digest(title, body)) return yield* Effect.fail("Conflict" as const)
      return { write: false, row }
    }
    if (request._tag === "Update" && (row === undefined || ticket(row).version !== request.version))
      return yield* Effect.fail("Conflict" as const)
    const state = request._tag === "Create" ? "open" : request.state
    const initial = row?.initial ?? digest(title, body)
    const revision = randomBytes(16).toString("hex")
    return { write: true, row: { id, title, state, body, revision, initial } }
  })
