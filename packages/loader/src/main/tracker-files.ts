import { createHash } from "node:crypto"
import { lstat, mkdir, realpath } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"

import type { TrackerRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

export const digest = (...parts: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex")

const exists = Schema.is(Schema.Struct({ code: Schema.Literal("EEXIST") }))
const missing = Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") }))
export const unavailable = () => "Unavailable" as const
export const corrupt = () => "Corrupt" as const

// Check each component before descending, including junctions on Windows.
const directory = (folder: string) =>
  Effect.tryPromise({
    try: async () => {
      try {
        await mkdir(folder, { mode: 0o700 })
      } catch (cause) {
        if (!exists(cause)) throw cause
      }
      return (await lstat(folder)).isDirectory() && (await realpath(folder)) === folder
    },
    catch: unavailable,
  }).pipe(Effect.filterOrFail(Boolean, unavailable))

/** The IPC schema constrains plugin names. Project IDs, including Windows paths, are opaque. */
export const trackerFolder = (configFile: string, request: TrackerRequest) =>
  Effect.gen(function* () {
    const file = resolve(configFile)
    let folder = yield* Effect.tryPromise({
      try: () => realpath(dirname(file)),
      catch: unavailable,
    })
    for (const segment of [
      `${basename(file)}.trackers`,
      `plugin-${request.plugin}`,
      `project-${digest(request.projectId).slice(0, 32)}`,
      request.source.kind,
    ]) {
      folder = join(folder, segment)
      yield* directory(folder)
    }
    return folder
  })

export const regularFile = (file: string) =>
  Effect.tryPromise({
    try: () => lstat(file),
    catch: (cause) => (missing(cause) ? ("Missing" as const) : unavailable()),
  }).pipe(
    Effect.catchIf(
      (code) => code === "Missing",
      () => Effect.void,
    ),
    Effect.filterOrFail(
      (info) => info === undefined || (info.isFile() && info.nlink === 1),
      unavailable,
    ),
  )
