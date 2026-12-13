import { type TrackerReply, TrackerRequest } from "@chatgpt-mod/protocol"
import { Effect, Option, Schema, Semaphore } from "effect"

import { trackerFolder } from "./tracker-files.ts"
import { runGh } from "./tracker-gh.ts"
import { github } from "./tracker-github.ts"
import { localKey } from "./tracker-local.ts"
import { markdown } from "./tracker-markdown.ts"
import { sqlite } from "./tracker-sqlite.ts"

const localLock = Semaphore.makeUnsafe(1)
const decode = Schema.decodeUnknownOption(TrackerRequest, { onExcessProperty: "error" })

/** IPC has already checked the plugin and its permissions. Keep local work independent of gh. */
export const makeTrackerHandler =
  (run: typeof runGh) =>
  (configFile: string, input: TrackerRequest): Effect.Effect<TrackerReply> => {
    // Capture a validated copy before resolving paths or waiting for another writer.
    const parsed = decode(input)
    if (Option.isNone(parsed)) return Effect.succeed({ _tag: "Error", code: "InvalidRequest" })
    const request = parsed.value
    return Effect.gen(function* () {
      if (
        Object.values(request).some((value) => typeof value === "string" && !value.isWellFormed())
      )
        return yield* Effect.fail("InvalidRequest" as const)
      const folder = yield* trackerFolder(configFile, request)
      const { source } = request
      if (source.kind === "github") return yield* github(run, folder, source.repo, request)
      const key = localKey(request)
      if (key === undefined) return yield* Effect.fail("InvalidRequest" as const)
      const local = source.kind === "markdown" ? markdown : sqlite
      return yield* local(folder, request, key).pipe(
        Effect.uninterruptible,
        Semaphore.withPermit(localLock),
      )
    }).pipe(
      Effect.catch((code) => Effect.succeed({ _tag: "Error", code } as const)),
      Effect.catchDefect(() =>
        Effect.succeed({
          _tag: "Error",
          code:
            request.source.kind === "github" && request._tag !== "List"
              ? "Unconfirmed"
              : "Unavailable",
        } as const),
      ),
    )
  }

export const handleTracker = makeTrackerHandler(runGh)
