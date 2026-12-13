import { Effect } from "effect"

import { ExeHashError } from "../errors.ts"

const encoder = new TextEncoder()

const matchesAt = (haystack: Uint8Array, needle: Uint8Array, at: number) =>
  needle.every((byte, i) => haystack[at + i] === byte)

const positionsOf = (haystack: Uint8Array, needle: Uint8Array) => {
  const found: Array<number> = []
  const first = needle[0]
  if (first === undefined) return found
  for (let at = haystack.indexOf(first); at !== -1; at = haystack.indexOf(first, at + 1)) {
    if (matchesAt(haystack, needle, at)) found.push(at)
  }
  return found
}

/**
 * ChatGPT.exe embeds, in clear, the SHA-256 of each ASAR header (resource INTEGRITY/ELECTRONASAR).
 * Replaces the app.asar hash in place; both hashes are 64 hex characters, so sizes are unchanged.
 */
export const replaceHeaderHash = (exe: Uint8Array, original: string, patched: string) => {
  const positions = positionsOf(exe, encoder.encode(original))
  const [position] = positions
  if (positions.length !== 1 || position === undefined || original.length !== patched.length) {
    return Effect.fail(
      new ExeHashError({
        occurrences: positions.length,
        message: `expected the ASAR header hash once in the executable, found ${positions.length}`,
      }),
    )
  }
  const copy = exe.slice()
  copy.set(encoder.encode(patched), position)
  return Effect.succeed(copy)
}
