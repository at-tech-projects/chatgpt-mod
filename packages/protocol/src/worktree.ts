import { Schema } from "effect"

import { PluginId } from "./schemas.ts"

const Id = Schema.String.check(
  Schema.isBetweenLength(1, 512),
  Schema.isTrimmed(),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)

const target = {
  plugin: PluginId.check(Schema.isMaxLength(120)),
  projectId: Id,
  chatId: Id,
  agentId: Id,
  key: Id,
}

// The page may propose its current directory only for the native consent dialog.
// The Git operations below continue to accept opaque identifiers only.
export const WorktreeAccessRequest = Schema.Struct({
  plugin: target.plugin,
  projectId: Id,
  chatId: Id,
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
const turn = { ...target, turnId: Id }
const Commit = Schema.Struct({
  turnId: Id,
  base: Revision,
  fingerprint: Fingerprint,
  paths: Schema.Array(Id).check(Schema.isBetweenLength(1, 32)),
  revision: Schema.NullOr(Revision),
})

export const WorktreeRequest = Schema.Union([
  Schema.TaggedStruct("Acquire", target),
  Schema.TaggedStruct("Release", target),
  Schema.TaggedStruct("Check", target),
  Schema.TaggedStruct("Preflight", target),
  Schema.TaggedStruct("PreviewCommit", { ...turn, base: Revision }),
  Schema.TaggedStruct("Commit", { ...turn, base: Revision, fingerprint: Fingerprint }),
  Schema.TaggedStruct("CommitReceipt", turn),
  Schema.TaggedStruct("Available", target),
])
export type WorktreeRequest = typeof WorktreeRequest.Type

export const WorktreeReply = Schema.Union([
  Schema.TaggedStruct("Ready", {
    cwd: Schema.String.check(
      Schema.isBetweenLength(1, 32_767),
      Schema.isTrimmed(),
      Schema.isPattern(/^[^\p{Cc}]+$/u),
    ),
    branch: Id,
    head: Id,
    commit: Schema.optionalKey(Schema.NullOr(Commit)),
  }),
  Schema.TaggedStruct("Released", {}),
  Schema.TaggedStruct("Available", {}),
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
