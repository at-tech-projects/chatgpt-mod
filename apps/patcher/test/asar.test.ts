import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect } from "effect"

import { FileEntry, parseAsar, readEntry } from "../src/archive/asar.ts"
import { renderBootstrap, withBootstrap } from "../src/archive/bootstrap.ts"
import { replaceHeaderHash } from "../src/archive/exe.ts"
import { patchMainEntry } from "../src/archive/patch-entry.ts"
import { makeAsar, makeExe, sha256 } from "./support/fixtures.ts"

const decoder = new TextDecoder()
const encoder = new TextEncoder()
const run = <A, E>(effect: Effect.Effect<A, E, BunServices.BunServices>) =>
  Effect.runPromise(Effect.provide(effect, BunServices.layer))
const runExit = <A, E>(effect: Effect.Effect<A, E, BunServices.BunServices>) =>
  Effect.runPromiseExit(Effect.provide(effect, BunServices.layer))

const app = (main = "./.vite/build/main.js", source = "module.exports = 42\n") =>
  makeAsar(
    {
      "package.json": JSON.stringify({ name: "app", main }),
      ".vite/build/main.js": source,
      ".vite/build/chunk.js": "chunk()",
    },
    8,
  )

const prepend = (stub: string) => (source: Uint8Array) => withBootstrap(source, stub)

test("the main entry gets the stub, a valid integrity record and a new header hash", async () => {
  const original = app()
  const patched = await run(patchMainEntry(original.bytes, prepend("boot();")))
  expect(patched.entry).toBe(".vite/build/main.js")
  expect(patched.originalHeaderHash).toBe(original.headerHash)

  const archive = await run(parseAsar(patched.bytes))
  expect(sha256(encoder.encode(archive.headerString))).toBe(patched.patchedHeaderHash)
  const main = await run(readEntry(archive, ".vite/build/main.js"))
  const content = decoder.decode(main.bytes)
  expect(content).toBe("boot();module.exports = 42\n")
  expect(main.entry.integrity.hash).toBe(sha256(main.bytes))
  expect(main.entry.integrity.blocks).toEqual(
    [0, 8, 16, 24].map((at) => sha256(main.bytes.subarray(at, at + 8))),
  )
  const chunk = await run(readEntry(archive, ".vite/build/chunk.js"))
  expect(decoder.decode(chunk.bytes)).toBe("chunk()")
})

test("a leading use strict directive stays first", () => {
  const source = encoder.encode('"use strict";run()')
  expect(decoder.decode(withBootstrap(source, "boot();"))).toBe('"use strict";boot();run()')
})

test("the stub reads the loader override and never throws", () => {
  const stub = renderBootstrap("C:\\Users\\me\\loader.cjs")
  expect(stub).toContain('process.env["CHATGPT_MOD_LOADER"] || "C:\\\\Users\\\\me\\\\loader.cjs"')
  expect(stub).toContain("catch (error)")
  expect(stub.endsWith("\n")).toBe(true)
})

test("unpacked, missing or corrupt entries are rejected", async () => {
  const unpacked = makeAsar({
    "package.json": JSON.stringify({ main: "main.js" }),
    "main.js!": "x",
  })
  const missing = makeAsar({ "package.json": JSON.stringify({ main: "gone.js" }) })
  const exits = await Promise.all(
    [unpacked.bytes, missing.bytes, encoder.encode("not an archive at all")].map((bytes) =>
      runExit(patchMainEntry(bytes, prepend("boot();"))),
    ),
  )
  expect(exits.map((exit) => exit._tag)).toEqual(["Failure", "Failure", "Failure"])
})

test("the executable hash is replaced only when it occurs exactly once", async () => {
  const before = "a".repeat(64)
  const after = "b".repeat(64)
  const patched = await run(replaceHeaderHash(makeExe(before, "c".repeat(64)), before, after))
  expect(decoder.decode(patched)).toContain(after)
  expect(decoder.decode(patched)).not.toContain(before)
  expect(patched.length).toBe(makeExe(before, "c".repeat(64)).length)
  const exits = await Promise.all(
    [makeExe("c".repeat(64)), makeExe(before, before)].map((exe) =>
      runExit(replaceHeaderHash(exe, before, after)),
    ),
  )
  expect(exits.map((exit) => exit._tag)).toEqual(["Failure", "Failure"])
})

test("integrity records decode with the archive schema", () => {
  expect(FileEntry.fields.integrity.fields.algorithm.literal).toBe("SHA256")
})
