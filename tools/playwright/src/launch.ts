import { codexHomeSeed } from "@chatgpt-mod/scripted-model"
import { Effect, FileSystem, Path } from "effect"

import { DesktopError } from "./errors.ts"
import { ONBOARDED_STATE } from "./onboarding.ts"
import { launchCopy, stopCopy } from "./patcher.ts"

const freePort = Effect.sync(() => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null) })
  const port = server.port ?? 0
  void server.stop(true)
  return port
})

/** A disposable seed folder: removed file by file, then the folder (no recursive removal). */
const seedFolder = (files: Readonly<Record<string, string>>) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      // The patcher refuses links in the path: macOS /var points to /private/var.
      const dir = yield* fs.realPath(
        yield* fs.makeTempDirectory({ prefix: "chatgpt-mod-desktop-seed-" }),
      )
      for (const [name, text] of Object.entries(files)) {
        if (name.includes("/") || name === "." || name === "..")
          return yield* new DesktopError({ message: "seed files must be plain names: " + name })
        yield* fs.writeFileString(path.join(dir, name), text, { mode: 0o600 })
      }
      return dir
    }),
    (dir) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        for (const name of Object.keys(files)) yield* fs.remove(path.join(dir, name))
        // Bun refuses to remove a directory without the flag. The folder was just emptied of the
        // files written above, and a new entry keeps it: the flag removes this folder only.
        if ((yield* fs.readDirectory(dir)).length === 0) yield* fs.remove(dir, { recursive: true })
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning("seed folder kept: " + dir + " (" + error.message + ")"),
        ),
      ),
  )

/**
 * Launches a disposable copy whose Codex home routes the model to `url`, and stops this run
 * only when the scope closes.
 */
export const launchRun = (
  options: {
    readonly seed?: Readonly<Record<string, string>> | undefined
    readonly examples?: boolean | undefined
    readonly onboarding?: boolean | undefined
  },
  url: string,
) =>
  Effect.gen(function* () {
    const onboarded = options.onboarding === true ? {} : ONBOARDED_STATE
    const seed = yield* seedFolder({ ...onboarded, ...options.seed, ...codexHomeSeed(url) })
    const port = yield* freePort
    return yield* Effect.acquireRelease(
      launchCopy({ port, seed, examples: options.examples === true }),
      (output) =>
        stopCopy(output.run).pipe(
          Effect.catch((error) => Effect.logWarning(error.message)),
          Effect.asVoid,
        ),
    )
  })
