import { Schema } from "effect"

import { Entry, Save } from "../model.ts"

export const Session = Schema.Struct({
  id: Schema.NonEmptyString,
  scope: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  archived: Schema.Boolean,
  revision: Schema.Natural,
  updated: Schema.String,
})
export type Session = typeof Session.Type
export const State = Schema.Struct({
  session: Session,
  entries: Schema.Record(Schema.String, Entry),
  undo: Schema.String,
  redo: Schema.String,
})
export type State = typeof State.Type
const ids = Schema.Array(Schema.NonEmptyString)
export const Action = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("edit"), save: Save }),
  Schema.Struct({ kind: Schema.Literals(["undo", "redo", "resetAll"]) }),
  Schema.Struct({ kind: Schema.Literals(["reset", "include", "exclude"]), ids }),
])
export type Action = typeof Action.Type
export const RequestData = Schema.Struct({
  session: Schema.NonEmptyString,
  revision: Schema.Natural,
  token: Schema.NonEmptyString,
  action: Action,
})
export type RequestData = typeof RequestData.Type
export const Manage = Schema.Struct({
  session: Schema.NonEmptyString,
  revision: Schema.Natural,
  kind: Schema.Literals(["create", "duplicate", "rename", "archive", "restore", "delete"]),
  name: Schema.optional(Schema.String),
})
export type Manage = typeof Manage.Type
