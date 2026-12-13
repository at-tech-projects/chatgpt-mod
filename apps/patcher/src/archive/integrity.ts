import { Effect } from "effect"

import { sha256Hex } from "../hash.ts"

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
