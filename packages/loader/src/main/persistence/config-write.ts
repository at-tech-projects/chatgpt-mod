import { lstat, open, realpath, rename, unlink } from "node:fs/promises"
import { dirname, relative } from "node:path"

import { Effect, Schema, Semaphore } from "effect"

import { readStorageSnapshot } from "./storage-files.ts"

const writes = Semaphore.makeUnsafe(1)
const missing = Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") }))
const exists = Schema.is(Schema.Struct({ code: Schema.Literal("EEXIST") }))
const conflict = () => "ConfigConflict" as const
const unavailable = () => "ConfigUnavailable" as const

const checkParent = (path: string) =>
  Effect.tryPromise({
    try: async () => {
      const info = await lstat(path, { bigint: true })
      return info.isDirectory() && info.ino !== 0n && relative(path, await realpath(path)) === ""
    },
    catch: (cause) => (missing(cause) ? conflict() : unavailable()),
  }).pipe(Effect.filterOrFail(Boolean, conflict))

const legacyStageAbsent = (path: string) =>
  Effect.tryPromise({
    try: () =>
      lstat(path).then(
        () => false,
        (cause: unknown) => {
          if (missing(cause)) return true
          throw cause
        },
      ),
    catch: unavailable,
  })

export const readConfigText = (file: string) =>
  readStorageSnapshot(file, Infinity).pipe(
    Effect.map((snapshot) => snapshot?.text),
    Effect.mapError(unavailable),
  )

/** Reserve the CLI's exclusive stage before preparing and rechecking the next configuration. */
export const publishConfig = <E, E2>(
  file: string,
  prepare: Effect.Effect<
    { readonly text: string; readonly unchanged: Effect.Effect<boolean, E2> },
    E
  >,
) =>
  Effect.gen(function* () {
    const stage = file + ".worktrees.partial"
    yield* checkParent(dirname(file))
    const handle = yield* Effect.tryPromise({
      try: () => open(stage, "wx", 0o600),
      catch: (cause) => (exists(cause) ? conflict() : unavailable()),
    })
    yield* Effect.gen(function* () {
      const { text, unchanged } = yield* prepare.pipe(
        Effect.onError(() => Effect.ignore(Effect.tryPromise(() => handle.close()))),
      )
      yield* Effect.tryPromise({
        try: async () => {
          try {
            await handle.writeFile(text, "utf8")
            await handle.sync()
          } finally {
            await handle.close()
          }
        },
        catch: unavailable,
      })
      if (
        (yield* readConfigText(stage)) !== text ||
        !(yield* legacyStageAbsent(file + ".partial")) ||
        !(yield* unchanged)
      )
        return yield* Effect.fail(conflict())
      yield* Effect.tryPromise({ try: () => rename(stage, file), catch: unavailable })
    }).pipe(Effect.onError(() => Effect.ignore(Effect.tryPromise(() => unlink(stage)))))
  }).pipe(Effect.uninterruptible, Semaphore.withPermit(writes))
