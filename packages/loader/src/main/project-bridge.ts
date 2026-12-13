import { BridgeChannels, ModConfig, WorktreeReply, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema, Semaphore } from "effect"
import type { WebContents } from "electron"

import { handleBridge, hasPagePlugin } from "./electron.ts"
import { readStorageConfig } from "./storage-files.ts"
import { worktreeAccessHandler } from "./worktree-access.ts"
import { localPath } from "./worktree-files.ts"
import { handleWorktree } from "./worktree.ts"

const decodeConfig = Schema.decodeUnknownEffect(Schema.fromJsonString(ModConfig))

export const authorizedConfig = (file: string, sender: WebContents, plugin: string) =>
  readStorageConfig(file).pipe(
    Effect.flatMap(decodeConfig),
    Effect.mapError(() => "Unavailable" as const),
    Effect.filterOrFail(
      (config) => hasPagePlugin(sender, plugin) && config.plugins[plugin]?.enabled !== false,
      () => "PermissionDenied" as const,
    ),
  )

export type WorktreeBackend = typeof handleWorktree
const strict = { onExcessProperty: "error" } as const
const unavailable = { _tag: "Error", code: "Unavailable" } as const
const unconfirmed = { _tag: "Error", code: "Unconfirmed" } as const
const worktreeLock = Semaphore.makeUnsafe(1)
const decodeWorktree = Schema.decodeUnknownEffect(WorktreeRequest, strict)
const decodeWorktreeReply = Schema.decodeUnknownEffect(WorktreeReply, strict)

const worktreeHandler =
  (configFile: string, backend = handleWorktree) =>
  (payload: unknown, sender: WebContents): Effect.Effect<WorktreeReply> =>
    Effect.gen(function* () {
      const request = yield* decodeWorktree(payload).pipe(
        Effect.mapError(() => "InvalidRequest" as const),
      )
      // Recheck the page and the mapping after waiting for other windows.
      const { worktreeProjects } = yield* authorizedConfig(configFile, sender, request.plugin)
      const { projectId } = request
      const root =
        worktreeProjects && Object.hasOwn(worktreeProjects, projectId)
          ? worktreeProjects[projectId]
          : undefined
      if (root === undefined || !localPath(root))
        return yield* Effect.fail("PermissionDenied" as const)
      if (request._tag === "Available") return { _tag: "Available" } as const
      const expected = request._tag === "Release" ? "Released" : "Ready"
      const failure =
        request._tag === "Check" || request._tag === "Preflight" ? unavailable : unconfirmed
      return yield* Effect.suspend(() => backend(root, request)).pipe(
        Effect.flatMap(decodeWorktreeReply),
        Effect.map((reply) =>
          reply._tag === "Error" || reply._tag === expected ? reply : failure,
        ),
        Effect.catchCause(() => Effect.succeed(failure)),
        Effect.uninterruptible,
      )
    }).pipe(
      Semaphore.withPermit(worktreeLock),
      Effect.catch((code) => Effect.succeed({ _tag: "Error", code } as const)),
      Effect.catchDefect(() => Effect.succeed(unavailable)),
    )

export const installWorktreeBridge = (
  file: string,
  writes: Semaphore.Semaphore,
  run: <A>(effect: Effect.Effect<A>) => Promise<A>,
  backend?: WorktreeBackend,
) => {
  const worktree = worktreeHandler(file, backend)
  const access = worktreeAccessHandler(file, writes)
  handleBridge(BridgeChannels.worktree, (payload, sender) => run(worktree(payload, sender)))
  handleBridge(BridgeChannels.worktreeAccess, (payload, sender) => run(access(payload, sender)))
}
