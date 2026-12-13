import { Schema } from "effect"

import { PluginId } from "../schemas.ts"

/** Maximum on-disk size of one plugin's snapshot, including keys and JSON escaping. */
export const STORAGE_QUOTA_BYTES = 4_194_304

const Id = Schema.String.check(Schema.isBetweenLength(1, 512), Schema.isTrimmed())
const Positive = Schema.Int.check(Schema.isGreaterThan(0))
const Scope = { projectId: Id, chatId: Schema.NullOr(Id) }
const Target = { plugin: PluginId.check(Schema.isMaxLength(120)), ...Scope }
const Document = { version: Positive, json: Schema.String }
const Snapshot = { ...Document, revision: Positive }

/** The loader validates the JSON envelope. The plugin's codec stays in the renderer. */
export const StorageEntry = Schema.Struct({ ...Scope, key: Id, ...Snapshot })
export type StorageEntry = typeof StorageEntry.Type

export const StorageRequest = Schema.Union([
  Schema.TaggedStruct("Usage", Target),
  Schema.TaggedStruct("Read", { ...Target, key: Id }),
  Schema.TaggedStruct("CompareAndSet", {
    ...Target,
    key: Id,
    ...Document,
    expectedRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    fromVersion: Schema.optionalKey(Positive),
  }),
  Schema.TaggedStruct("List", {
    ...Target,
    after: Schema.NullOr(Id),
    limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  }),
])
export type StorageRequest = typeof StorageRequest.Type

/** Only the requesting window receives the result. Errors never contain paths or values. */
export const StorageReply = Schema.Union([
  Schema.TaggedStruct("Usage", { usedBytes: Schema.Natural, quotaBytes: Positive }).check(
    Schema.makeFilter(({ usedBytes, quotaBytes }) => usedBytes <= quotaBytes),
  ),
  Schema.TaggedStruct("Read", { entry: Schema.NullOr(Schema.Struct(Snapshot)) }),
  Schema.TaggedStruct("Written", { revision: Positive }),
  Schema.TaggedStruct("Page", {
    keys: Schema.Array(Id).check(Schema.isMaxLength(100)),
    nextCursor: Schema.NullOr(Id),
  }),
  Schema.TaggedStruct("Error", {
    code: Schema.Literals([
      "InvalidRequest",
      "PermissionDenied",
      "Conflict",
      "VersionMismatch",
      "QuotaExceeded",
      "Corrupt",
      "Unavailable",
    ]),
  }),
])
export type StorageReply = typeof StorageReply.Type
