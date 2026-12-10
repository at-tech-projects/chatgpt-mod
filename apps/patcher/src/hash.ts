import { Crypto, Effect } from "effect"

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

export const sha256Hex = (bytes: Uint8Array) =>
  Effect.gen(function* () {
    const crypto = yield* Crypto.Crypto
    return toHex(yield* crypto.digest("SHA-256", bytes))
  })

/** Integrity record checked by Electron for every packed file (whole hash + per-block hashes). */
export const integrityOf = (content: Uint8Array, blockSize: number) =>
  Effect.gen(function* () {
    const offsets = Array.from(
      { length: Math.ceil(content.length / blockSize) },
      (_, i) => i * blockSize,
    )
    const blocks = yield* Effect.forEach(offsets, (offset) =>
      sha256Hex(content.subarray(offset, offset + blockSize)),
    )
    return { algorithm: "SHA256", hash: yield* sha256Hex(content), blockSize, blocks } as const
  })
