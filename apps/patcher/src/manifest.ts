import { Effect, FileSystem, Option, Schema } from "effect"

/** install.json, written after each successful install and read by status and launch. */
export const InstallManifest = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  storeVersion: Schema.String,
  storeLocation: Schema.String,
  appDir: Schema.String,
  entry: Schema.String,
  originalHeaderHash: Schema.String,
  patchedHeaderHash: Schema.String,
  loaderFile: Schema.String,
  plugins: Schema.Array(Schema.String),
  installedAt: Schema.String,
})
export type InstallManifest = typeof InstallManifest.Type

const ManifestJson = Schema.fromJsonString(InstallManifest)

export const readManifest = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (!(yield* fs.exists(file))) return Option.none<InstallManifest>()
    const decoded = yield* fs
      .readFileString(file)
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(ManifestJson)), Effect.option)
    if (Option.isNone(decoded)) yield* Effect.logWarning(`ignoring unreadable ${file}`)
    return decoded
  })

export const writeManifest = (file: string, manifest: InstallManifest) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.writeFileString(file, `${JSON.stringify(manifest, null, 2)}\n`)
  })
