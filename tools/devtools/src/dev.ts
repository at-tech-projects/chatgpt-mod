import { Effect, FileSystem, Path, Stream } from "effect"

import { buildAll } from "./build/build.ts"
import { reloadPages } from "./cdp/commands.ts"

const WATCHED = ["packages", "plugins", "apps/preview/src"]

/**
 * Rebuilds on every source change, then reloads the app pages when a debugging port is given
 * (start the copy with `chatgpt-mod launch --dev --debug-port <port>`). Main-process changes
 * (packages/loader/src/main) need an app restart.
 */
export const dev = (root: string, port: number | undefined) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const rebuild = buildAll(root).pipe(
      Effect.andThen(port === undefined ? Effect.void : reloadPages(port).pipe(Effect.asVoid)),
      Effect.catch((error) => Effect.logError(error.message)),
    )
    yield* rebuild
    yield* Effect.logInfo("watching sources (Ctrl+C to stop)")
    yield* Stream.mergeAll(
      WATCHED.map((dir) => fs.watch(path.join(root, dir), { recursive: true })),
      { concurrency: "unbounded" },
    ).pipe(
      Stream.filter((event) => !/node_modules|[\\/]dist[\\/]/u.test(event.path)),
      Stream.debounce("300 millis"),
      Stream.runForEach(() => rebuild),
    )
  })
