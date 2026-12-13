import { Effect, FileSystem, Path, Schema } from "effect"

/**
 * A path that is not local, lies under WindowsApps, or is not the expected kind of entry.
 * `reason` lets a caller translate the refusal into its own vocabulary.
 */
export class UnsafePathError extends Schema.TaggedError<
  UnsafePathError,
  { readonly brand: unique symbol }
>()("UnsafePathError", {
  reason: Schema.Literals(["location", "directory", "file"]),
  message: Schema.String,
}) {}

/** Type of the entry itself (links are not followed), or `undefined` when it does not exist. */
export const fileType = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.lstat(file).pipe(
      Effect.map((info) => info.type),
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.void,
      ),
    )
  })

/**
 * Windows junctions and links must not redirect a directory the patcher reads or writes. Every
 * existing ancestor must be a real directory. A missing tail is accepted so it can be created.
 */
export const checkDirectory = (dir: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    if (
      !path.isAbsolute(dir) ||
      /^[\\/]{2}/u.test(dir) ||
      /(?:^|[\\/])windowsapps(?:[\\/]|$)/iu.test(dir)
    ) {
      return yield* new UnsafePathError({
        reason: "location",
        message: "expected a local absolute directory outside WindowsApps",
      })
    }
    const normalized = path.normalize(dir)
    const root = path.parse(normalized).root
    let current = root
    for (const part of normalized.slice(root.length).split(path.sep)) {
      current = path.join(current, part)
      const type = yield* fileType(current)
      if (type === undefined) return
      if (type !== "Directory") {
        return yield* new UnsafePathError({ reason: "directory", message: "unsafe directory" })
      }
    }
  })

/** Reads a regular file. A missing file, a link or any other kind of entry is refused. */
export const readFile = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if ((yield* fileType(file)) !== "File") {
      return yield* new UnsafePathError({ reason: "file", message: "missing or unsafe file" })
    }
    return yield* fs.readFile(file)
  })
