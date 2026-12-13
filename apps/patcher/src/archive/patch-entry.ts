import { Effect, Schema } from "effect"

import { AsarFormatError } from "../errors.ts"
import { sha256Hex } from "../hash.ts"
import { type AsarArchive, parseAsar, readEntry, serializeAsar, withEntry } from "./asar.ts"
import { integrityOf } from "./integrity.ts"

interface EntryPatch {
  readonly bytes: Uint8Array
  /** Path of the patched entry inside the archive (package.json "main"). */
  readonly entry: string
  readonly originalHeaderHash: string
  readonly patchedHeaderHash: string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const PackageJson = Schema.fromJsonString(Schema.Struct({ main: Schema.String }))

const mainEntry = (archive: AsarArchive) =>
  readEntry(archive, "package.json").pipe(
    Effect.flatMap(({ bytes }) => Schema.decodeEffect(PackageJson)(decoder.decode(bytes))),
    Effect.mapError((error) => new AsarFormatError({ message: `package.json: ${error.message}` })),
    Effect.map(({ main }) => main.replace(/^\.\//u, "")),
  )

/**
 * Rewrites the archive's main entry with `transform`. The new content is appended after the
 * existing data (other offsets stay valid), and the entry's offset, size and integrity are
 * updated. The caller must replace originalHeaderHash by patchedHeaderHash in the executable.
 */
export const patchMainEntry = (asar: Uint8Array, transform: (source: Uint8Array) => Uint8Array) =>
  Effect.gen(function* () {
    const archive = yield* parseAsar(asar)
    const entry = yield* mainEntry(archive)
    const original = yield* readEntry(archive, entry)
    const content = transform(original.bytes)
    const integrity = yield* integrityOf(content, original.entry.integrity.blockSize)
    const header = withEntry(archive.header, entry.split("/"), {
      ...original.raw,
      offset: String(archive.data.length),
      size: content.length,
      integrity,
    })
    const headerString = JSON.stringify(header)
    return {
      bytes: serializeAsar(headerString, archive.data, content),
      entry,
      originalHeaderHash: yield* sha256Hex(encoder.encode(archive.headerString)),
      patchedHeaderHash: yield* sha256Hex(encoder.encode(headerString)),
    } satisfies EntryPatch
  })
