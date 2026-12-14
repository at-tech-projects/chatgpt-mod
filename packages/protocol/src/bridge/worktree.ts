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
const turn = { ...target, turnId: OpaqueId }
const Commit = Schema.Struct({
  turnId: OpaqueId,
  base: Revision,
  fingerprint: Fingerprint,
  paths: Schema.Array(OpaqueId).check(Schema.isBetweenLength(1, 32)),
  revision: Schema.NullOr(Revision),
})

export const WorktreeRequest = Schema.Union([
  Schema.TaggedStruct("Acquire", { ...target, bases: Schema.optionalKey(Bases) }),
  Schema.TaggedStruct("Release", target),
  Schema.TaggedStruct("Check", target),
  Schema.TaggedStruct("Preflight", target),
  Schema.TaggedStruct("PreviewCommit", { ...turn, base: Revision }),
  Schema.TaggedStruct("Commit", { ...turn, base: Revision, fingerprint: Fingerprint }),
  Schema.TaggedStruct("CommitReceipt", turn),
  Schema.TaggedStruct("Available", target),
  // Save an at-rest agent's uncommitted changes on a dedicated ref, then clean its checkout.
  Schema.TaggedStruct("Shelve", target),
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
  }),
  Schema.TaggedStruct("Released", {}),
  Schema.TaggedStruct("Available", {}),
  Schema.TaggedStruct("Integrated", { branch: OpaqueId, head: Revision }),
  Schema.TaggedStruct("Shelved", { saved: Schema.NullOr(Saved) }),
  Schema.TaggedStruct("Error", {
    code: Schema.Literals([
      "PermissionDenied",
      "Unavailable",
      "Conflict",
      "Dirty",
      "InvalidRequest",
      "Unconfirmed",
    ]),
  }),
])
export type WorktreeReply = typeof WorktreeReply.Type
