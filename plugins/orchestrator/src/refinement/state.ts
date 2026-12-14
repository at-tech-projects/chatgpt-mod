import {
  defineStore,
  trackerSourceKey,
  type TrackerSource,
  type TrackerTicket,
} from "@chatgpt-mod/sdk"
import { Schema } from "effect"

import { Links } from "../project/catalog.ts"

const target = Schema.Struct({
  id: Schema.NonEmptyString,
  title: Schema.String,
  version: Schema.NonEmptyString,
})
const part = Schema.Struct({
  title: Schema.String,
  body: Schema.String,
  selected: Schema.Boolean,
  depends: Schema.Array(Schema.Natural),
  unresolved: Schema.optionalKey(Schema.String),
  confirmedLinks: Schema.NullOr(Links),
  createdId: Schema.NullOr(Schema.NonEmptyString),
  pending: Schema.Boolean,
})
export type Part = typeof part.Type
export const RefinementState = Schema.Struct({
  origin: Schema.String,
  idea: Schema.String,
  outcome: Schema.String,
  scope: Schema.String,
  criteria: Schema.String,
  decisions: Schema.String,
  questions: Schema.String,
  deferred: Schema.String,
  paused: Schema.Boolean,
  target: Schema.NullOr(target),
  parts: Schema.Array(part),
  pendingTitle: Schema.NullOr(Schema.String),
  conversion: Schema.NullOr(
    Schema.Struct({
      id: Schema.NonEmptyString,
      ticketIds: Schema.Array(Schema.NonEmptyString),
    }),
  ),
  /** Key of the split proposed in the chat that the results come from. */
  plan: Schema.optionalKey(Schema.String),
})
export type RefinementState = typeof RefinementState.Type

// Always open the SDK storage for { projectId, chatId }. The board's drafts are project-wide.
export const refinementStore = (source: TrackerSource) =>
  defineStore("refinement/" + trackerSourceKey(source), 1, Schema.NullOr(RefinementState))

export type RefinementEdit = {
  input: TrackerTicket | { title: string; body: string }
  links: Links | undefined
}

export const reference = ({ id, title, version }: TrackerTicket) => ({ id, title, version })

export const initialState = (
  seed: string,
  origin: string,
  ticket?: TrackerTicket,
): RefinementState => ({
  origin,
  idea: seed,
  outcome: "",
  scope: "",
  criteria: "",
  decisions: "",
  questions: "",
  deferred: "",
  paused: false,
  target: ticket ? reference(ticket) : null,
  parts: [],
  pendingTitle: null,
  conversion: null,
})

export const started = (state: RefinementState) =>
  state.parts.some((p) => p.createdId !== null || p.pending)

export const replacePart = (state: RefinementState, index: number, patch: Partial<Part>) => ({
  ...state,
  parts: state.parts.map((item, i) => (i === index ? { ...item, ...patch } : item)),
})
