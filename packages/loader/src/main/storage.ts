import { join } from "node:path"

import {
  ModConfig,
  STORAGE_QUOTA_BYTES,
  StorageEntry,
  type StorageReply,
  StorageRequest,
} from "@chatgpt-mod/protocol"
import { Effect, Option, Schema, Semaphore } from "effect"

import { publishStorageFile, readStorageConfig, readStorageSnapshot } from "./storage-files.ts"

const lock = Semaphore.makeUnsafe(1)
const strict = { onExcessProperty: "error" } as const
const decode = Schema.decodeUnknownEffect(StorageRequest, strict)
const validJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))
const Snapshot = Schema.Struct({
  format: Schema.Literal(1),
  plugin: Schema.String,
  entries: Schema.Array(StorageEntry),
})
const parse = Schema.decodeUnknownEffect(Schema.fromJsonString(Snapshot), strict)
const config = Schema.decodeUnknownEffect(Schema.fromJsonString(ModConfig))

const sameScope = (entry: StorageEntry, request: StorageRequest) =>
  entry.projectId === request.projectId && entry.chatId === request.chatId

const validEntries = (entries: ReadonlyArray<StorageEntry>) => {
  const keys = new Set<string>()
  for (const entry of entries) {
    const key = JSON.stringify([entry.projectId, entry.chatId, entry.key])
    if (keys.has(key) || Option.isNone(validJson(entry.json))) return false
    keys.add(key)
  }
  return true
}

const readEntries = (file: string, plugin: string) =>
  Effect.gen(function* () {
    const data = yield* readStorageSnapshot(file, STORAGE_QUOTA_BYTES)
    if (data === undefined) return { entries: [], usedBytes: 0 }
    const snapshot = yield* parse(data.text).pipe(Effect.mapError(() => "Corrupt" as const))
    if (snapshot.plugin !== plugin || !validEntries(snapshot.entries)) {
      return yield* Effect.fail("Corrupt" as const)
    }
    return { entries: snapshot.entries, usedBytes: data.usedBytes }
  })

const list = (
  entries: ReadonlyArray<StorageEntry>,
  request: Extract<StorageRequest, { _tag: "List" }>,
): StorageReply => {
  const { after, limit } = request
  const matching = entries
    .filter((entry) => sameScope(entry, request) && (after === null || entry.key > after))
    .map((entry) => entry.key)
    .toSorted()
  const keys = matching.slice(0, limit)
  return { _tag: "Page", keys, nextCursor: matching.length > limit ? (keys.at(-1) ?? null) : null }
}

const commit = (
  file: string,
  entries: ReadonlyArray<StorageEntry>,
  current: StorageEntry | undefined,
  request: Extract<StorageRequest, { _tag: "CompareAndSet" }>,
) =>
  Effect.gen(function* () {
    const { expectedRevision, fromVersion, plugin, projectId, chatId, key, version, json } = request
    if ((current?.revision ?? 0) !== expectedRevision)
      return yield* Effect.fail("Conflict" as const)
    if (
      fromVersion === undefined
        ? current !== undefined && current.version !== version
        : current?.version !== fromVersion || version <= fromVersion
    ) {
      return yield* Effect.fail("VersionMismatch" as const)
    }
    const revision = expectedRevision + 1
    if (!Number.isSafeInteger(revision) || Option.isNone(validJson(json))) {
      return yield* Effect.fail("InvalidRequest" as const)
    }
    const next = { projectId, chatId, key, version, revision, json }
    const updated = [...entries.filter((entry) => entry !== current), next]
    const bytes = new TextEncoder().encode(JSON.stringify({ format: 1, plugin, entries: updated }))
    if (bytes.length > STORAGE_QUOTA_BYTES) return yield* Effect.fail("QuotaExceeded" as const)
    yield* publishStorageFile(file, bytes, STORAGE_QUOTA_BYTES)
    return { _tag: "Written", revision } as const
  })

const execute = (configFile: string, request: StorageRequest) =>
  Effect.gen(function* () {
    const { plugin } = request
    const settings = yield* readStorageConfig(configFile).pipe(
      Effect.flatMap(config),
      Effect.mapError(() => "Unavailable" as const),
    )
    if (settings.plugins[plugin]?.enabled === false)
      return yield* Effect.fail("PermissionDenied" as const)
    const file = join(`${configFile}.storage`, `plugin-${plugin}.json`)
    const { entries, usedBytes } = yield* readEntries(file, plugin)
    if (request._tag === "Usage")
      return { _tag: "Usage", usedBytes, quotaBytes: STORAGE_QUOTA_BYTES } as const
    if (request._tag === "List") return list(entries, request)
    const current = entries.find((entry) => sameScope(entry, request) && entry.key === request.key)
    if (request._tag === "CompareAndSet") return yield* commit(file, entries, current, request)
    const entry =
      current === undefined
        ? null
        : { version: current.version, revision: current.revision, json: current.json }
    return { _tag: "Read", entry } as const
  })

/** One lock across all renderer windows. Cancellation must not release it during a rename. */
export const makeStorageHandler =
  (configFile: string) =>
  (payload: unknown): Effect.Effect<StorageReply> =>
    Effect.gen(function* () {
      const request = yield* decode(payload).pipe(Effect.mapError(() => "InvalidRequest" as const))
      if (request._tag === "CompareAndSet" && request.json.length > STORAGE_QUOTA_BYTES) {
        return yield* Effect.fail("QuotaExceeded" as const)
      }
      return yield* execute(configFile, request).pipe(
        Effect.uninterruptible,
        Semaphore.withPermit(lock),
      )
    }).pipe(
      Effect.catch((code) => Effect.succeed({ _tag: "Error", code } as const)),
      Effect.catchDefect(() => Effect.succeed({ _tag: "Error", code: "Unavailable" } as const)),
    )
