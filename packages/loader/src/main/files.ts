import { readdir, readFile } from "node:fs/promises"

import { Effect, Schema } from "effect"

/**
 * Narrow Node adapter (docs/adr/0005): the loader runs inside Electron's main process where the
 * Bun platform layer is not available.
 */
class LoaderFileError extends Schema.TaggedError<
  LoaderFileError,
  { readonly brand: unique symbol }
>()("LoaderFileError", { path: Schema.String, message: Schema.String }) {}

export const readText = (path: string) =>
  Effect.tryPromise({
    try: () => readFile(path, "utf8"),
    catch: (cause) => new LoaderFileError({ path, message: String(cause) }),
  })

export const listDirectories = (path: string) =>
  Effect.tryPromise({
    try: () => readdir(path, { withFileTypes: true }),
    catch: (cause) => new LoaderFileError({ path, message: String(cause) }),
  }).pipe(
    Effect.map((entries) =>
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .toSorted(),
    ),
  )
