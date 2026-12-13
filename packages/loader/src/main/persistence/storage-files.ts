import { randomUUID } from "node:crypto"
import { lstat, mkdir, open, readFile, rename, unlink } from "node:fs/promises"
import { dirname } from "node:path"

import { Effect, Schema } from "effect"

// Tracker files and Git receipts keep their original limit.
const fileLimit = 1_048_576
const missing = Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") }))
const unavailable = () => "Unavailable" as const
const decodeUtf8 = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes)

/** Only a missing file denotes an empty store. Reject links and malformed UTF-8. */
export const readStorageSnapshot = (file: string, limit: number) =>
  Effect.tryPromise({
    try: async () => {
      const parent = await lstat(dirname(file))
      if (!parent.isDirectory()) return "Unavailable" as const
      const info = await lstat(file)
      if (!info.isFile() || info.nlink !== 1) return "Unavailable" as const
      if (info.size > limit) return "Corrupt" as const
      const bytes = await readFile(file)
      if (bytes.byteLength > limit) return "Corrupt" as const
      return { text: decodeUtf8(bytes), usedBytes: bytes.byteLength }
    },
    catch: (cause) => (missing(cause) ? ("Missing" as const) : unavailable()),
  }).pipe(
    Effect.catchIf(
      (code) => code === "Missing",
      () => Effect.void,
    ),
    Effect.filterOrFail(
      (result) => typeof result !== "string",
      (result) => (result === "Corrupt" ? result : unavailable()),
    ),
  )

export const readStorageFile = (file: string) =>
  readStorageSnapshot(file, fileLimit).pipe(Effect.map((result) => result?.text))

export const readStorageConfig = (file: string) =>
  Effect.tryPromise({
    try: async () => decodeUtf8(await readFile(file)),
    catch: (cause) => (missing(cause) ? ("Missing" as const) : unavailable()),
  }).pipe(
    Effect.catchIf(
      (code) => code === "Missing",
      () => Effect.succeed("{}"),
    ),
  )

/** Flush and close before publishing. Orphaned temporary files are never read as commits. */
export const publishStorageFile = (file: string, bytes: Uint8Array, limit = fileLimit) =>
  Effect.tryPromise({
    try: async () => {
      if (bytes.byteLength > limit) return false
      const folder = dirname(file)
      await mkdir(folder, { recursive: true, mode: 0o700 })
      if (!(await lstat(folder)).isDirectory()) return false
      const temporary = `${file}.${randomUUID()}.partial`
      const handle = await open(temporary, "wx", 0o600)
      try {
        try {
          await handle.writeFile(bytes)
          await handle.sync()
        } finally {
          await handle.close()
        }
        await rename(temporary, file)
        return true
      } catch (cause) {
        await unlink(temporary).catch(() => {
          // Keep the original write failure. A partial file cannot replace the snapshot.
        })
        throw cause
      }
    },
    catch: unavailable,
  }).pipe(Effect.filterOrFail(Boolean, unavailable), Effect.asVoid)
