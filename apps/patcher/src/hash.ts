import { Crypto, Effect } from "effect"

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

export const sha256Hex = (bytes: Uint8Array) =>
  Effect.gen(function* () {
    const crypto = yield* Crypto.Crypto
    return toHex(yield* crypto.digest("SHA-256", bytes))
  })
