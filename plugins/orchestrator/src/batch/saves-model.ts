import { Schema } from "effect"

/** Why an attempt left uncommitted changes. It decides the choice offered by default. */
export const SaveCause = Schema.Literals([
  "report",
  "error",
  "blocked",
  "interrupted",
  "stopped",
  "question",
  "leftover",
])
export type SaveCause = typeof SaveCause.Type

/** What the next attempt does with a save. */
export type SavedChoice = "restore" | "discard" | "agent"

const Paths = Schema.Array(Schema.String)
const Restored = Schema.Struct({
  target: Schema.NonEmptyString,
  from: Schema.NonEmptyString,
  merged: Schema.Boolean,
  paths: Paths,
  total: Schema.Int,
  skipped: Paths,
  skippedTotal: Schema.Int,
})

// Uncommitted changes of an attempt, saved by the host on a dedicated ref before release.
export const Shelf = Schema.Struct({
  taskId: Schema.NonEmptyString,
  attempt: Schema.Int,
  revision: Schema.NonEmptyString,
  base: Schema.NonEmptyString,
  ref: Schema.NonEmptyString,
  paths: Paths,
  total: Schema.Int,
  // Absent in journals written before several saves were kept: the save was pending.
  state: Schema.optionalKey(
    Schema.Literals(["pending", "restored", "discarded", "agent", "leftover", "dropped"]),
  ),
  cause: Schema.optionalKey(SaveCause),
  /** Attempt that took, discarded or received this save. */
  next: Schema.optionalKey(Schema.Int),
  restored: Schema.optionalKey(Restored),
  /** Restored files the next commit no longer contains. */
  removed: Schema.optionalKey(Paths),
})
export type Shelf = typeof Shelf.Type

/** Ignored files moved out of a copy by the host. Never deleted. */
export const Parked = Schema.Struct({
  taskId: Schema.NonEmptyString,
  attempt: Schema.Int,
  path: Schema.NonEmptyString,
  entries: Paths,
  total: Schema.Int,
})
export type Parked = typeof Parked.Type

/** A copy recorded on its branch before an answer to the same agent. */
export const Checkpoint = Schema.Struct({
  taskId: Schema.NonEmptyString,
  attempt: Schema.Int,
  revision: Schema.NonEmptyString,
  head: Schema.NonEmptyString,
  paths: Paths,
  total: Schema.Int,
  skipped: Paths,
  skippedTotal: Schema.Int,
})
export type Checkpoint = typeof Checkpoint.Type
