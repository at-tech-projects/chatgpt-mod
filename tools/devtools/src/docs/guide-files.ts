import { Effect, FileSystem, Path } from "effect"

import { DocumentationError } from "./errors.ts"

/** Relative file names of one plugin guide. Fails when the folder or index.md is missing or unsafe. */
export const guideFiles = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const files = new Set<string>()
    const folders = [""]
    const missing = new DocumentationError({ message: `Missing plugin guide: ${dir}/index.md` })
    if (!(yield* fs.exists(dir)) || (yield* fs.lstat(dir)).type !== "Directory")
      return yield* missing
    // Walk one level at a time so a junction cannot redirect a recursive scan.
    for (const folder of folders) {
      for (const name of yield* fs.readDirectory(path.join(dir, folder))) {
        if (name === "node_modules") continue
        const file = folder === "" ? name : `${folder}/${name}`
        const { type } = yield* fs.lstat(path.join(dir, file))
        if (type === "Directory") folders.push(file)
        else if (type === "File") files.add(file)
        else return yield* new DocumentationError({ message: `Unsafe guide entry: ${dir}/${file}` })
      }
    }
    if (!files.has("index.md")) return yield* missing
    return files
  })
