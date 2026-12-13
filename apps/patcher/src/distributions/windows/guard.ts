import { Effect, FileSystem, Path } from "effect"

import { ProcessError } from "../../errors.ts"

const normalize = (value: string) => value.replaceAll("/", "\\").toLowerCase().replace(/\\+$/u, "")

/** True when the path is the Store folder, one of its children, or has a WindowsApps segment. */
export const isOfficialPath = (candidate: string, storeLocation?: string) => {
  const value = normalize(candidate)
  if (value.split("\\").includes("windowsapps")) return true
  if (storeLocation === undefined) return false
  const store = normalize(storeLocation)
  return value === store || value.startsWith(store + "\\")
}

/** Canonical form of a path whose tail may not exist yet: the nearest existing ancestor is resolved. */
const canonical = (
  target: string,
): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const parent = path.dirname(target)
    const resolved = yield* fs.realPath(target).pipe(Effect.option)
    if (resolved._tag === "Some") return resolved.value
    if (parent === target) return target
    return path.join(yield* canonical(parent), path.basename(target))
  })

/** Refuses any write destination that resolves into the official Store install. */
export const assertOutsideOfficial = (
  destinations: ReadonlyArray<string>,
  storeLocation?: string,
) =>
  Effect.gen(function* () {
    for (const destination of destinations) {
      for (const candidate of [destination, yield* canonical(destination)]) {
        if (isOfficialPath(candidate, storeLocation))
          return yield* new ProcessError({
            message: `refusing to write under the official install: ${destination}`,
          })
      }
    }
  })
