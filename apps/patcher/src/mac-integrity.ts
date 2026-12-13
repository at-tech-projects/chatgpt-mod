import { Effect, FileSystem, Option, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { sha256Hex } from "./hash.ts"
import { MacCopyError } from "./mac-layout.ts"
import { macCommand } from "./mac-processes.ts"

// Electron 41+ seals all archive hashes together, including the untouched webview.
// https://github.com/electron/electron/blob/main/shell/common/asar/integrity_digest.mm
const Entries = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      algorithm: Schema.Literal("SHA256"),
      hash: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u)),
    }),
  ),
)

export const macDigest = (entries: typeof Entries.Type) =>
  sha256Hex(
    new TextEncoder().encode(
      Object.entries(entries)
        .toSorted(([a], [b]) => (a < b ? -1 : Number(a > b)))
        .map(([key, entry]) => key + entry.algorithm + entry.hash)
        .join(""),
    ),
  )

const run = (binary: string, args: string[]) =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((s) => s.string(ChildProcess.make(binary, args))),
  )

export const digestOffset = (headers: string) => {
  const sections = [
    ...headers.matchAll(
      /sectname __asar_integrity\s+segname __DATA_CONST\s+addr \S+\s+size 0x0*42\s+offset (\d+)/gu,
    ),
  ]
  const offset = Number(sections[0]?.[1])
  return sections.length === 1 && Number.isSafeInteger(offset + 66) && offset > 0
    ? BigInt(offset + 32)
    : undefined
}

const frameworkDir = (bundle: string) => bundle + "/Contents/Frameworks/Codex Framework.framework"

const readSlot = (binary: string) =>
  Effect.gen(function* () {
    const offset = digestOffset(yield* run("/usr/bin/otool", ["-l", binary]))
    if (offset === undefined)
      return yield* new MacCopyError({
        message: "Expected a single Electron ASAR integrity section",
      })
    const fs = yield* FileSystem.FileSystem
    const file = yield* fs.open(binary)
    yield* file.seek(offset, "start")
    const data = Option.getOrUndefined(yield* file.readAlloc(34))
    if (data?.length !== 34 || data[0] !== 1 || data[1] !== 1)
      return yield* new MacCopyError({ message: "Unsupported ASAR digest format" })
    return { offset: offset + 2n, hash: data.subarray(2).toHex() }
  }).pipe(Effect.scoped)

export const bundleSeal = (bundle: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const dir = frameworkDir(bundle)
    const binary = yield* fs.realPath(dir + "/Codex Framework")
    if (!binary.startsWith(dir + "/Versions/"))
      return yield* new MacCopyError({ message: "Unexpected framework location" })
    const json = yield* run("/usr/bin/plutil", [
      "-extract",
      "ElectronAsarIntegrity",
      "json",
      "-o",
      "-",
      bundle + "/Contents/Info.plist",
    ])
    const entries = yield* Schema.decodeEffect(Entries)(json)
    const slot = yield* readSlot(binary)
    if (slot.hash !== (yield* macDigest(entries)))
      return yield* new MacCopyError({
        message: "Electron framework digest does not match Info.plist",
      })
    return { binary, entries, offset: slot.offset }
  })

const sign = (file: string) =>
  macCommand("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", file])

export const signCopy = (
  copy: string,
  seal: Effect.Success<ReturnType<typeof bundleSeal>>,
  hash: string,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const framework = frameworkDir(copy)
    if (
      !seal.binary.startsWith(framework + "/Versions/") ||
      (yield* fs.realPath(seal.binary)) !== seal.binary
    )
      return yield* new MacCopyError({ message: "Framework is outside the staged bundle" })
    const digest = yield* macDigest({
      ...seal.entries,
      "Resources/app.asar": { algorithm: "SHA256", hash },
    })
    // The Bun file adapter does not honor seek on writeAll. Rebuild the staged file.
    const bytes = yield* fs.readFile(seal.binary)
    bytes.set(Uint8Array.fromHex(digest), Number(seal.offset))
    yield* fs.writeFile(seal.binary, bytes)
    yield* bundleSeal(copy)
    const helpers = yield* fs.realPath(framework + "/Helpers")
    if (!helpers.startsWith(framework + "/Versions/"))
      return yield* new MacCopyError({ message: "Unexpected helpers location" })
    for (const name of yield* fs.readDirectory(helpers)) {
      if (!name.endsWith(".app")) continue
      const helper = helpers + "/" + name
      if ((yield* fs.realPath(helper)) !== helper)
        return yield* new MacCopyError({ message: "Redirected helper" })
      yield* sign(helper)
    }
    yield* sign(framework)
    yield* sign(copy)
  })
