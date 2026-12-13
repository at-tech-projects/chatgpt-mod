import { Schema } from "effect"

import { PluginId } from "./schemas.ts"

const Id = Schema.String.check(
  Schema.isBetweenLength(1, 512),
  Schema.isTrimmed(),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)
const Repo = Schema.String.check(
  Schema.isMaxLength(140),
  Schema.isPattern(
    /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\/(?!\.{1,2}$)[a-zA-Z0-9_.-]{1,100}$/u,
  ),
)

export const TrackerSource = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("sqlite") }),
  Schema.Struct({ kind: Schema.Literal("markdown") }),
  Schema.Struct({ kind: Schema.Literal("github"), repo: Repo }),
])
export type TrackerSource = typeof TrackerSource.Type

const Content = {
  title: Schema.String.check(
    Schema.isBetweenLength(1, 256),
    Schema.isPattern(/^[^\p{Cc}]+$/u),
    Schema.isPattern(/\S/u),
  ),
  body: Schema.String.check(
    Schema.isMaxLength(65_536),
    Schema.makeFilter((s) => !s.includes("\0")),
  ),
}
const Ticket = { id: Id, ...Content, state: Schema.Literals(["open", "closed"]), version: Id }

export const TrackerTicket = Schema.Struct({
  ...Ticket,
  url: Schema.optionalKey(
    Schema.String.check(
      Schema.isMaxLength(512),
      Schema.isPattern(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues\/[1-9]\d*$/u),
    ),
  ),
})
export type TrackerTicket = typeof TrackerTicket.Type

const Target = {
  plugin: PluginId.check(Schema.isMaxLength(120)),
  projectId: Id,
  source: TrackerSource,
}

export const TrackerRequest = Schema.Union([
  Schema.TaggedStruct("List", { ...Target, cursor: Schema.NullOr(Id) }),
  Schema.TaggedStruct("Create", { ...Target, ...Content, requestId: Id }),
  Schema.TaggedStruct("Update", { ...Target, ...Ticket }),
])
export type TrackerRequest = typeof TrackerRequest.Type

export const TrackerReply = Schema.Union([
  Schema.TaggedStruct("Page", {
    tickets: Schema.Array(TrackerTicket).check(Schema.isMaxLength(100)),
    nextCursor: Schema.NullOr(Id),
  }),
  Schema.TaggedStruct("Saved", { ticket: TrackerTicket }),
  Schema.TaggedStruct("Error", {
    code: Schema.Literals([
      "InvalidRequest",
      "PermissionDenied",
      "Unavailable",
      "Conflict",
      "Unconfirmed",
      "Corrupt",
      "Unsupported",
    ]),
  }),
])
export type TrackerReply = typeof TrackerReply.Type
