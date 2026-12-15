import { Effect, FileSystem, Path } from "effect"

import { checkDirectory } from "../../filesystem/paths.ts"
import { automationLoaderLog } from "./automation.ts"
import { MacCopyError } from "./layout.ts"

/**
 * The two logs of one launch. `log` receives the copy's stderr. `loaderLog` receives the loader
 * lines of this launch only, so no other copy can confirm its start. A disposable run keeps it
 * in its own folder, removed with the run. A persistent launch pairs it with its `log`.
 */
export const launchLogs = (root: string, devRoot: string, automation: boolean, id: string) => ({
  log: root + "/launch-" + id + ".log",
  loaderLog: automation ? devRoot + "/" + automationLoaderLog : root + "/loader-" + id + ".log",
})

/** Creates the empty loader log of a launch. An existing entry, even a link, is refused. */
export const createLoaderLog = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* checkDirectory(path.dirname(file))
    yield* fs.writeFileString(file, "", { flag: "wx", mode: 0o600 })
  }).pipe(Effect.mapError(() => new MacCopyError({ message: "Unsafe path: " + file })))

/** The graphics prewarmer is also an app:// page. Only the main window proves startup. */
export const injectedCount = (log: string) => {
  const count = /\b(\d+) plugin\(s\) injected into app:\/\/-\/index\.html(?=[?#"\s]|$)/u.exec(
    log,
  )?.[1]
  return count === undefined ? undefined : Number(count)
}

/**
 * Startup proof read from the launch's own loader log, created empty before the copy starts.
 * Lines written by another copy never reach this file.
 */
export const waitForWindow = (loaderLog: string, log: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const text = yield* fs.readFileString(loaderLog).pipe(Effect.orElseSucceed(() => ""))
    const count = injectedCount(text)
    if (count === undefined)
      return yield* new MacCopyError({
        message: "No injection in the main window. See " + loaderLog + " and " + log,
      })
    return count
  })
