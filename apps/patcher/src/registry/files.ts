import { Effect, Schema } from "effect"

import {
  checkDirectory as checkPath,
  readFile as readPath,
  type UnsafePathError,
} from "../filesystem/paths.ts"

class RegistryError extends Schema.TaggedError<RegistryError, { readonly brand: unique symbol }>()(
  "RegistryError",
  { message: Schema.String },
) {}

export const refused = (message: string) => new RegistryError({ message })

const messages = {
  location: "expected a local absolute directory outside WindowsApps",
  directory: "unsafe registry or plugin directory",
  file: "missing or unsafe registry or plugin file",
} as const

const registryRefusal = (error: UnsafePathError) => Effect.fail(refused(messages[error.reason]))

/** The shared path checks, reported as registry refusals with the registry's messages. */
export const checkDirectory = (dir: string) =>
  checkPath(dir).pipe(Effect.catchTag("UnsafePathError", registryRefusal))

export const readFile = (file: string) =>
  readPath(file).pipe(Effect.catchTag("UnsafePathError", registryRefusal))
