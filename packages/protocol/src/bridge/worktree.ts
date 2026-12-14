import { Schema } from "effect"

import { PluginId } from "../schemas.ts"
import { OpaqueId } from "./opaque-id.ts"

const target = {
  plugin: PluginId.check(Schema.isMaxLength(120)),
  projectId: OpaqueId,
  chatId: OpaqueId,
  agentId: OpaqueId,
  key: OpaqueId,
}

// The page may propose its current directory only for the native consent dialog.
// The Git operations below continue to accept opaque identifiers only.
export const WorktreeAccessRequest = Schema.Struct({
  plugin: target.plugin,
  projectId: OpaqueId,
  chatId: OpaqueId,
  cwd: Schema.String.check(
    Schema.isBetweenLength(1, 32_767),
    Schema.isTrimmed(),
    Schema.isPattern(/^[^\p{Cc}]+$/u),
  ),
})
export type WorktreeAccessRequest = typeof WorktreeAccessRequest.Type

export const WorktreeAccessReply = Schema.Literals([
  "Available",
  "Cancelled",
  "NotRepository",
  "Conflict",
  "Unavailable",
])
export type WorktreeAccessReply = typeof WorktreeAccessReply.Type

const Revision = Schema.String.check(Schema.isPattern(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u))
const Fingerprint = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u))
// Reviewed revisions merged into a ticket's first checkout. Older hosts reject the key.
const Bases = Schema.Array(Revision).check(Schema.isBetweenLength(1, 16))
const Saved = Schema.Struct({
  revision: Revision,
  base: Revision,
  ref: OpaqueId,
  paths: Schema.Array(OpaqueId).check(Schema.isMaxLength(64)),
  total: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
})
const scope = { plugin: target.plugin, projectId: OpaqueId, chatId: OpaqueId }
const Paths = Schema.Array(OpaqueId).check(Schema.isMaxLength(64))
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
/** Operations a host announces. Clients ignore names they do not know. */
export const WorktreeFeature = Schema.Literals([
  "restore",
  "checkpoint",
  "saved-changes",
  "park-ignored",
])
export type WorktreeFeature = typeof WorktreeFeature.Type
// A saved commit brought into a new checkout. Skipped paths stay only in the saved commit.
const Restored = Schema.Struct({
  saved: Revision,
  from: Revision,
  merged: Schema.Boolean,
  paths: Paths,
  total: Count,
  skipped: Paths,
  skippedTotal: Count,
})
const SavedFile = Schema.Struct({
  path: OpaqueId,
  change: Schema.Literals(["added", "modified", "deleted"]),
  binary: Schema.Boolean,
  added: Schema.NullOr(Count),
  removed: Schema.NullOr(Count),
  restorable: Schema.Boolean,
  atHead: Schema.Literals(["saved", "changed", "missing"]),
})
const Parked = Schema.Struct({
  path: Schema.String.check(
    Schema.isBetweenLength(1, 32_767),
    Schema.isTrimmed(),
    Schema.isPattern(/^[^\p{Cc}]+$/u),
  ),
  entries: Paths,
  total: Count,
})
const turn = { ...target, turnId: OpaqueId }
const Commit = Schema.Struct({
  turnId: OpaqueId,
  base: Revision,
  fingerprint: Fingerprint,
  paths: Schema.Array(OpaqueId).check(Schema.isBetweenLength(1, 32)),
  revision: Schema.NullOr(Revision),
})

export const WorktreeRequest = Schema.Union([
  Schema.TaggedStruct("Acquire", {
    ...target,
    bases: Schema.optionalKey(Bases),
    // A saved commit of the same key to bring into the new checkout. Older hosts reject the key.
    restore: Schema.optionalKey(Revision),
  }),
  Schema.TaggedStruct("Release", target),
  Schema.TaggedStruct("Check", target),
  Schema.TaggedStruct("Preflight", target),
  Schema.TaggedStruct("PreviewCommit", { ...turn, base: Revision }),
  Schema.TaggedStruct("Commit", { ...turn, base: Revision, fingerprint: Fingerprint }),
  Schema.TaggedStruct("CommitReceipt", turn),
  Schema.TaggedStruct("Available", target),
  // Save an at-rest agent's uncommitted changes on a dedicated ref, then clean its checkout.
  Schema.TaggedStruct("Shelve", target),
  // Older hosts answer InvalidRequest to every request below.
  Schema.TaggedStruct("Capabilities", scope),
  // Save an at-rest agent's checkout on its branch without removing its files.
  Schema.TaggedStruct("Checkpoint", target),
  // Move files ignored by Git to a sibling folder. Nothing is deleted.
  Schema.TaggedStruct("ParkIgnored", target),
  Schema.TaggedStruct("InspectSaved", { ...scope, key: OpaqueId, revision: Revision }),
  Schema.TaggedStruct("ListSaved", { ...scope, key: OpaqueId }),
  Schema.TaggedStruct("DropSaved", { ...scope, key: OpaqueId, revision: Revision }),
  // Fast-forward the main checkout's branch to a ticket revision. Never pushes.
  Schema.TaggedStruct("Integrate", {
    plugin: target.plugin,
    projectId: OpaqueId,
    chatId: OpaqueId,
    key: OpaqueId,
    revision: Revision,
  }),
])
export type WorktreeRequest = typeof WorktreeRequest.Type

export const WorktreeReply = Schema.Union([
  Schema.TaggedStruct("Ready", {
    cwd: Schema.String.check(
      Schema.isBetweenLength(1, 32_767),
      Schema.isTrimmed(),
      Schema.isPattern(/^[^\p{Cc}]+$/u),
    ),
    branch: OpaqueId,
    head: OpaqueId,
    commit: Schema.optionalKey(Schema.NullOr(Commit)),
    restored: Schema.optionalKey(Restored),
  }),
  Schema.TaggedStruct("Released", {}),
  Schema.TaggedStruct("Available", {}),
  Schema.TaggedStruct("Integrated", { branch: OpaqueId, head: Revision }),
  Schema.TaggedStruct("Shelved", { saved: Schema.NullOr(Saved) }),
  Schema.TaggedStruct("Capabilities", {
    features: Schema.Array(OpaqueId).check(Schema.isMaxLength(32)),
  }),
  Schema.TaggedStruct("Checkpointed", {
    saved: Schema.NullOr(Saved),
    head: Revision,
    skipped: Paths,
    skippedTotal: Count,
  }),
  Schema.TaggedStruct("Parked", { parked: Schema.NullOr(Parked) }),
  Schema.TaggedStruct("SavedChanges", {
    revision: Revision,
    base: Revision,
    applies: Schema.Literals(["direct", "merge", "conflict", "contained"]),
    files: Schema.Array(SavedFile).check(Schema.isMaxLength(200)),
    total: Count,
    patch: Schema.String.check(Schema.isMaxLength(262_144)),
    truncated: Schema.Boolean,
  }),
  Schema.TaggedStruct("SavedList", { entries: Schema.Array(Saved).check(Schema.isMaxLength(64)) }),
  Schema.TaggedStruct("Dropped", {}),
  Schema.TaggedStruct("Error", {
    code: Schema.Literals([
      "PermissionDenied",
      "Unavailable",
      "Conflict",
      "Dirty",
      "InvalidRequest",
      "Unconfirmed",
      "Diverged",
    ]),
  }),
])
export type WorktreeReply = typeof WorktreeReply.Type
