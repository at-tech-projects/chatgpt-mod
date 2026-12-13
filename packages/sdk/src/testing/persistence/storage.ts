import { Effect } from "effect"

import { Storage, type StorageError, type StorageScope } from "../../persistence/storage.ts"

interface Entry extends StorageScope {
  readonly key: string
  readonly version: number
  readonly revision: number
  readonly json: string
}

const canWrite = (entry: Entry | undefined, version: number, fromVersion?: number) =>
  fromVersion === undefined
    ? entry === undefined || entry.version === version
    : entry?.version === fromVersion && version > fromVersion

const read = (entry: Entry | undefined) =>
  entry === undefined
    ? null
    : { revision: entry.revision, version: entry.version, json: entry.json }

/** Reuse the service across simulated windows or restarts. Faults can change between calls. */
export const fakeStorage = (
  options: {
    readonly quotaBytes?: number
    readonly failure?: () => StorageError["code"] | undefined
  } = {},
): Storage["Service"] => {
  const plugins = new Map<string, { entries: ReadonlyArray<Entry>; usedBytes: number }>()
  const quota = options.quotaBytes ?? Storage.quotaBytes
  return Storage.fromHost((request) =>
    Effect.sync(() => {
      const code = options.failure?.()
      if (code !== undefined) return { _tag: "Error", code }
      const { plugin, projectId, chatId } = request
      const snapshot = plugins.get(plugin) ?? { entries: [], usedBytes: 0 }
      if (request._tag === "Usage")
        return { _tag: "Usage", usedBytes: snapshot.usedBytes, quotaBytes: quota }
      const { entries } = snapshot
      const scoped = entries.filter(
        (entry) => entry.projectId === projectId && entry.chatId === chatId,
      )
      if (request._tag === "List") return list(scoped, request.after, request.limit)
      const current = scoped.find((entry) => entry.key === request.key)
      if (request._tag === "Read") return { _tag: "Read", entry: read(current) }
      const { key, version, expectedRevision, fromVersion, json } = request
      if ((current?.revision ?? 0) !== expectedRevision) return { _tag: "Error", code: "Conflict" }
      if (!canWrite(current, version, fromVersion)) {
        return { _tag: "Error", code: "VersionMismatch" }
      }
      const revision = expectedRevision + 1
      const next = { projectId, chatId, key, version, revision, json }
      const updated = [...entries.filter((entry) => entry !== current), next]
      const text = JSON.stringify({ format: 1, plugin, entries: updated })
      const usedBytes = new TextEncoder().encode(text).byteLength
      if (usedBytes > quota) {
        return { _tag: "Error", code: "QuotaExceeded" }
      }
      plugins.set(plugin, { entries: updated, usedBytes })
      return { _tag: "Written", revision }
    }),
  )
}

const list = (entries: ReadonlyArray<Entry>, after: string | null, limit: number) => {
  const matching = entries
    .map((entry) => entry.key)
    .filter((key) => after === null || key > after)
    .toSorted()
  const keys = matching.slice(0, limit)
  return { _tag: "Page", keys, nextCursor: matching.length > limit ? (keys.at(-1) ?? null) : null }
}
