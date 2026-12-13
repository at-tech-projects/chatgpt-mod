import { createHash } from "node:crypto"
import type { BigIntStats } from "node:fs"
import { lstat, mkdir, readdir, realpath } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

import { Effect, Schema } from "effect"

import { publishStorageFile, readStorageFile } from "./storage-files.ts"

export const unavailable = () => "Unavailable" as const
export const conflict = () => "Conflict" as const
export const digest = (...parts: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex")

const device = /^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³]|conin\$|conout\$) *(?:\.|$)/iu
export const windowsName = (part: string) =>
  !device.test(part) && !/[. ]$/u.test(part) && !/[<>:"|?*]/u.test(part)

export const localPath = (path: string) =>
  isAbsolute(path) &&
  !/^[\\/]{2}|\p{Cc}/u.test(path) &&
  !path.split(/[\\/]/u).includes("..") &&
  (sep !== "\\" ||
    (/^[A-Za-z]:[\\/]/u.test(path) && path.slice(3).split(/[\\/]/u).every(windowsName)))

const missing = Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") }))
const exists = Schema.is(Schema.Struct({ code: Schema.Literal("EEXIST") }))

// Git for Windows and the configured root may differ in drive or directory casing.
export const samePath = (a: string, b: string) => relative(a, b) === ""

export const canonical = (path: string) =>
  Effect.tryPromise({ try: () => realpath(path), catch: unavailable }).pipe(
    Effect.filterOrFail((actual) => samePath(actual, path), conflict),
  )

export const absent = (path: string) =>
  Effect.tryPromise({
    try: async () => {
      await lstat(path)
      return false
    },
    catch: (cause) => (missing(cause) ? ("Missing" as const) : unavailable()),
  }).pipe(
    Effect.catchIf(
      (code) => code === "Missing",
      () => Effect.succeed(true),
    ),
  )

/** Bind ownership to the file identity, not just a reusable pathname. */
export const identity = (path: string, file = false) =>
  Effect.tryPromise({
    try: async () => {
      const info = await lstat(path, { bigint: true })
      const valid = file ? info.isFile() && info.nlink === 1n : info.isDirectory()
      if (!valid || info.ino === 0n) return null
      const actual = await realpath(path)
      if (!samePath(actual, path)) return null
      return digest(actual, String(info.dev), String(info.ino), String(info.birthtimeNs))
    },
    catch: (cause) => (missing(cause) ? conflict() : unavailable()),
  }).pipe(Effect.filterOrFail((id) => id !== null, conflict))

// Compare the opened handle with the path, including changes made in place.
export const versionOf = (info: BigIntStats) =>
  info.isFile() && info.nlink === 1n && info.ino !== 0n
    ? digest(
        String(info.dev),
        String(info.ino),
        String(info.birthtimeNs),
        String(info.size),
        String(info.mtimeNs),
        String(info.ctimeNs),
      )
    : null

export const fileVersion = (path: string) =>
  Effect.gen(function* () {
    yield* canonical(path)
    const info = yield* Effect.tryPromise({
      try: () => lstat(path, { bigint: true }),
      catch: conflict,
    })
    const version = versionOf(info)
    if (version === null) return yield* Effect.fail(conflict())
    return version
  })

// A null expectation requires absence. Only legacy pending receipts lack an expectation.
export const remainingDirectory = (cwd: string, expected: string | null | undefined) =>
  Effect.gen(function* () {
    const parent = dirname(cwd)
    if (yield* absent(parent)) return null
    const slot = yield* identity(parent)
    if (yield* absent(cwd)) return null
    const directory = yield* identity(cwd)
    const observed = digest(slot, directory)
    if (expected !== undefined && observed !== expected) return yield* Effect.fail(conflict())
    const entries = yield* Effect.tryPromise({ try: () => readdir(cwd), catch: unavailable })
    if (
      entries.length > 0 ||
      (yield* identity(cwd)) !== directory ||
      (yield* identity(parent)) !== slot
    )
      return yield* Effect.fail(conflict())
    return observed
  })

export const createDirectory = (path: string, exclusive = false) =>
  Effect.gen(function* () {
    yield* Effect.tryPromise({
      try: () => mkdir(path, { mode: 0o700 }),
      catch: (cause) => (exists(cause) ? conflict() : unavailable()),
    }).pipe(
      Effect.catchIf(
        (code) => !exclusive && code === "Conflict",
        () => Effect.void,
      ),
    )
    yield* identity(path)
  })

export const storage = (home: string, create: boolean) =>
  Effect.gen(function* () {
    const codex = join(home, ".codex")
    const base = join(codex, "worktrees")
    const records = join(base, ".codex-mod")
    yield* identity(home)
    for (const dir of [codex, base, records]) {
      if (create) yield* createDirectory(dir)
      else yield* identity(dir)
    }
    return { base, records }
  })

export const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u
const Hash = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u))
const Receipt = Schema.Struct({
  ticket: Hash,
  repository: Hash,
  owner: Hash,
  slot: Schema.String.check(Schema.isPattern(/^[a-f0-9]{32}$/u)),
  phase: Schema.Literals(["adding", "active", "removing", "released"]),
  proof: Schema.NullOr(Hash),
  directory: Schema.optionalKey(Hash),
  head: Schema.String.check(Schema.isPattern(oid)),
})
export type Receipt = typeof Receipt.Type
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Receipt), {
  onExcessProperty: "error",
})

export const readReceipt = (file: string) =>
  Effect.gen(function* () {
    yield* identity(dirname(file))
    const text = yield* readStorageFile(file)
    if (text === undefined) return null
    const receipt = yield* decode(text)
    if (
      (receipt.phase === "adding") !== (receipt.proof === null) ||
      (receipt.directory !== undefined &&
        receipt.phase !== "removing" &&
        receipt.phase !== "released")
    )
      return yield* Effect.fail(conflict())
    return receipt
  }).pipe(Effect.mapError(conflict))

const sameReceipt = Schema.toEquivalence(Schema.NullOr(Receipt))

export const stillOwned = (file: string, expected: Receipt | null) =>
  readReceipt(file).pipe(
    Effect.filterOrFail((actual) => sameReceipt(actual, expected), conflict),
    Effect.asVoid,
  )

export const saveReceipt = (file: string, previous: Receipt | null, receipt: Receipt) =>
  Effect.gen(function* () {
    yield* stillOwned(file, previous)
    yield* publishStorageFile(file, new TextEncoder().encode(JSON.stringify(receipt)))
  })

/** Validate the gitfile before running Git inside a checkout that might have been redirected. */
export const gitfile = (cwd: string, common: string) =>
  Effect.gen(function* () {
    const file = join(cwd, ".git")
    const pointer = yield* identity(file, true)
    const text = yield* readStorageFile(file).pipe(Effect.mapError(conflict))
    const raw = /^gitdir: ([^\p{Cc}]+)\r?\n?$/u.exec(text ?? "")?.[1]
    if (raw === undefined) return yield* Effect.fail(conflict())
    const admin = resolve(cwd, raw)
    if (!samePath(dirname(admin), join(common, "worktrees"))) return yield* Effect.fail(conflict())
    return { admin, pointer: digest(pointer, raw, yield* identity(admin)) }
  })
