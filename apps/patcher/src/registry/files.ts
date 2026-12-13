import { Effect, FileSystem, Path, Schema } from "effect"

class RegistryError extends Schema.TaggedError<RegistryError, { readonly brand: unique symbol }>()(
  "RegistryError",
  { message: Schema.String },
) {}

export const refused = (message: string) => new RegistryError({ message })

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

/** Windows junctions and links must not redirect either side of the installation. */
export const checkDirectory = (dir: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    if (
      !path.isAbsolute(dir) ||
      /^[\\/]{2}/u.test(dir) ||
      /(?:^|[\\/])windowsapps(?:[\\/]|$)/iu.test(dir)
    ) {
      return yield* refused("expected a local absolute directory outside WindowsApps")
    }
    const normalized = path.normalize(dir)
    const root = path.parse(normalized).root
    let current = root
    for (const part of normalized.slice(root.length).split(path.sep)) {
      current = path.join(current, part)
      const type = yield* fileType(current)
      if (type === undefined) return
      if (type !== "Directory") return yield* refused("unsafe registry or plugin directory")
    }
  })

export const readFile = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if ((yield* fileType(file)) !== "File") {
      return yield* refused("missing or unsafe registry or plugin file")
    }
    return yield* fs.readFile(file)
  })
