import { Effect, FileSystem, Path } from "effect"

import { withBootstrap } from "../../../archive/bootstrap.ts"
import { replaceHeaderHash } from "../../../archive/exe.ts"
import { patchMainEntry } from "../../../archive/patch-entry.ts"

/**
 * Reads the pristine app.asar and ChatGPT.exe from `sourceDir` (the Store install, never
 * written) and writes patched versions into `targetDir` (a full copy of the app folder).
 */
export const patchApp = (sourceDir: string, targetDir: string, bootstrap: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const asar = (dir: string) => path.join(dir, "resources", "app.asar")
    const exe = (dir: string) => path.join(dir, "ChatGPT.exe")
    const patched = yield* patchMainEntry(yield* fs.readFile(asar(sourceDir)), (source) =>
      withBootstrap(source, bootstrap),
    )
    const patchedExe = yield* replaceHeaderHash(
      yield* fs.readFile(exe(sourceDir)),
      patched.originalHeaderHash,
      patched.patchedHeaderHash,
    )
    yield* fs.writeFile(asar(targetDir), patched.bytes)
    yield* fs.writeFile(exe(targetDir), patchedExe)
    return patched
  })
