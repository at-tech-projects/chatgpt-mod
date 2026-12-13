import { open, rename, unlink } from "node:fs/promises"
import { dirname } from "node:path"

import { Effect } from "effect"

import { readStorageFile } from "../persistence/storage-files.ts"
import { absent, conflict, identity, unavailable } from "../worktrees/files.ts"

/** Publishes a grant through the CLI writer's exclusive stage. */
export const publishProjectConfig = (
  file: string,
  text: string,
  unchanged: Effect.Effect<boolean, string>,
) =>
  Effect.gen(function* () {
    const stage = file + ".worktrees.partial"
    yield* identity(dirname(file))
    const handle = yield* Effect.tryPromise({
      try: () => open(stage, "wx", 0o600),
      catch: conflict,
    })
    yield* Effect.gen(function* () {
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
        (yield* readStorageFile(stage)) !== text ||
        !(yield* absent(file + ".partial")) ||
        !(yield* unchanged)
      )
        return yield* Effect.fail(conflict())
      yield* Effect.tryPromise({ try: () => rename(stage, file), catch: unavailable })
    }).pipe(Effect.onError(() => Effect.ignore(Effect.tryPromise(() => unlink(stage)))))
  }).pipe(Effect.uninterruptible)
