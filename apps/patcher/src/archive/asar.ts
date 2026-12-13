import { Effect, Schema } from "effect"

import { AsarFormatError } from "../errors.ts"

/**
 * Electron ASAR layout: a Chromium pickle holding the header size, a pickle holding the JSON
 * header string, then the concatenated file data. Offsets in the header are relative to the
 * start of the data.
 */
export interface AsarArchive {
  readonly header: JsonObject
  readonly headerString: string
  readonly data: Uint8Array
}

export type JsonObject = Readonly<Record<string, unknown>>

export const FileEntry = Schema.Struct({
  offset: Schema.String,
  size: Schema.Int,
  unpacked: Schema.optionalKey(Schema.Boolean),
  integrity: Schema.Struct({
    algorithm: Schema.Literal("SHA256"),
    hash: Schema.String,
    blockSize: Schema.Int,
    blocks: Schema.Array(Schema.String),
  }),
})

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const fail = (message: string) => Effect.fail(new AsarFormatError({ message }))

export const parseAsar = (bytes: Uint8Array) =>
  Effect.gen(function* () {
    if (bytes.length < 16) return yield* fail("file is too small to be an ASAR archive")
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const headerPickleSize = view.getUint32(4, true)
    const headerLength = view.getUint32(12, true)
    const dataStart = 8 + headerPickleSize
    if (
      view.getUint32(0, true) !== 4 ||
      16 + headerLength > dataStart ||
      dataStart > bytes.length
    ) {
      return yield* fail("invalid ASAR header sizes")
    }
    const headerString = decoder.decode(bytes.subarray(16, 16 + headerLength))
    const header = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(
      headerString,
    ).pipe(Effect.mapError((error) => new AsarFormatError({ message: error.message })))
    if (!isJsonObject(header)) return yield* fail("ASAR header is not a JSON object")
    return { header, headerString, data: bytes.subarray(dataStart) } satisfies AsarArchive
  })

/** Raw header node at a slash-separated path (e.g. ".vite/build/early-bootstrap.js"). */
const nodeAt = (header: JsonObject, path: string) => {
  let node: unknown = header
  for (const segment of path.split("/")) {
    const files = isJsonObject(node) ? node["files"] : undefined
    node = isJsonObject(files) ? files[segment] : undefined
  }
  return isJsonObject(node) ? Effect.succeed(node) : fail(`${path} is not in the archive`)
}

/** Reads a packed file and its decoded header entry. */
export const readEntry = (archive: AsarArchive, path: string) =>
  Effect.gen(function* () {
    const raw = yield* nodeAt(archive.header, path)
    const entry = yield* Schema.decodeUnknownEffect(FileEntry)(raw).pipe(
      Effect.mapError((error) => new AsarFormatError({ message: `${path}: ${error.message}` })),
    )
    if (entry.unpacked === true) return yield* fail(`${path} is unpacked and cannot be patched`)
    const start = Number(entry.offset)
    if (!Number.isSafeInteger(start) || start + entry.size > archive.data.length) {
      return yield* fail(`${path} points outside the archive`)
    }
    return { raw, entry, bytes: archive.data.subarray(start, start + entry.size) }
  })

/** Returns a copy of `node` where the entry at `segments` is replaced by `entry`. */
export const withEntry = (
  node: JsonObject,
  segments: ReadonlyArray<string>,
  entry: JsonObject,
): JsonObject => {
  const [head, ...rest] = segments
  if (head === undefined) return entry
  const files = isJsonObject(node["files"]) ? node["files"] : {}
  const child = isJsonObject(files[head]) ? files[head] : {}
  return { ...node, files: { ...files, [head]: withEntry(child, rest, entry) } }
}

/** Serializes an archive whose data is `data` followed by `appended`. */
export const serializeAsar = (headerString: string, data: Uint8Array, appended: Uint8Array) => {
  const headerBytes = encoder.encode(headerString)
  const padding = (4 - (headerBytes.length % 4)) % 4
  const headerPickleSize = 8 + headerBytes.length + padding
  const out = new Uint8Array(8 + headerPickleSize + data.length + appended.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 4, true)
  view.setUint32(4, headerPickleSize, true)
  view.setUint32(8, 4 + headerBytes.length + padding, true)
  view.setUint32(12, headerBytes.length, true)
  out.set(headerBytes, 16)
  out.set(data, 8 + headerPickleSize)
  out.set(appended, 8 + headerPickleSize + data.length)
  return out
}
