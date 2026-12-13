import { dirname, join, resolve } from "node:path"

import { repositoryMetadata } from "@chatgpt-mod/shared"
import { Effect } from "effect"

import { digest } from "../persistence/digest.ts"
import { localPath } from "../persistence/local-path.ts"
import { readStorageFile } from "../persistence/storage-files.ts"
import { absent, canonical, identity } from "./files.ts"

const notRepository = () => "NotRepository" as const

// Before consent, inspect plain metadata only. Never search ancestor repositories.
export const inspectRepositoryRoot = (cwd: string) =>
  Effect.gen(function* () {
    if (!localPath(cwd) || /(?:^|[\\/])windowsapps(?:[\\/]|$)|[\p{Cf}\p{Zl}\p{Zp}]/iu.test(cwd))
      return yield* Effect.fail(notRepository())
    const root = yield* canonical(resolve(cwd))
    if (dirname(root) === root) return yield* Effect.fail(notRepository())
    const git = join(root, ".git")
    const id = digest(yield* identity(root), yield* identity(git))
    for (const dir of repositoryMetadata.requiredDirectories) yield* identity(join(git, dir))
    for (const dir of repositoryMetadata.optionalDirectories) {
      const path = join(git, dir)
      if (!(yield* absent(path))) yield* identity(path)
    }
    for (const name of repositoryMetadata.forbiddenEntries) {
      if (!(yield* absent(join(git, name)))) return yield* Effect.fail(notRepository())
    }
    const text = yield* readStorageFile(join(git, "config"))
    if (text === undefined || !repositoryMetadata.acceptsConfig(text))
      return yield* Effect.fail(notRepository())
    yield* identity(join(git, "HEAD"), true)
    return { root, id: digest(id, text) }
  }).pipe(Effect.mapError(notRepository))
