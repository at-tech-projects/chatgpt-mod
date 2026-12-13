import {
  BridgeChannels,
  type WorktreeAccessReply,
  WorktreeAccessRequest,
} from "@chatgpt-mod/protocol"
import { Effect, Option, Schema, Semaphore } from "effect"
import type { WebContents } from "electron"

import {
  type BridgeRunner,
  confirmWorktreeAccess,
  handleBridge,
  pageIdentity,
} from "../electron.ts"
import { conflict, samePath } from "../worktrees/files.ts"
import { repository, runGit } from "../worktrees/git.ts"
import { inspectRepositoryRoot } from "../worktrees/metadata.ts"
import { readGrantSnapshot } from "./authorization.ts"
import { publishProjectConfig } from "./config-write.ts"

const decode = Schema.decodeUnknownEffect(WorktreeAccessRequest, { onExcessProperty: "error" })
const notRepository = () => "NotRepository" as const

const grant = (
  file: string,
  sender: WebContents,
  request: WorktreeAccessRequest,
  writes: Semaphore.Semaphore,
) =>
  Effect.gen(function* () {
    const page = pageIdentity(sender)
    const before = yield* readGrantSnapshot(file, sender, request)
    const repo = yield* inspectRepositoryRoot(request.cwd)
    if (before.previous !== undefined)
      return samePath(before.previous, repo.root) ? ("Available" as const) : ("Conflict" as const)
    if (page !== pageIdentity(sender)) return yield* Effect.fail(conflict())
    if (!(yield* confirmWorktreeAccess(sender, request.plugin, repo.root)))
      return "Cancelled" as const
    if (page !== pageIdentity(sender) || (yield* inspectRepositoryRoot(request.cwd)).id !== repo.id)
      return yield* Effect.fail(conflict())
    // Verify that HEAD resolves to an actual commit before persisting a grant.
    yield* repository(runGit, repo.root).pipe(Effect.mapError(notRepository))
    const unchanged = Effect.gen(function* () {
      const latest = yield* readGrantSnapshot(file, sender, request)
      return latest.text === before.text && page === pageIdentity(sender)
    })
    const worktreeProjects = { ...before.projects, [request.projectId]: repo.root }
    const json = JSON.stringify({ ...before.raw, worktreeProjects }, null, 2) + "\n"
    // The settings bridge uses the same in-process write permit.
    yield* publishProjectConfig(file, json, unchanged).pipe(Semaphore.withPermit(writes))
    return "Available" as const
  })

const worktreeAccessHandler = (file: string, writes: Semaphore.Semaphore) => {
  const dialogs = Semaphore.makeUnsafe(1)
  return (payload: unknown, sender: WebContents): Effect.Effect<WorktreeAccessReply> =>
    decode(payload).pipe(
      Effect.flatMap((request) => grant(file, sender, request, writes)),
      dialogs.withPermitsIfAvailable(1),
      Effect.map(Option.getOrElse(() => "Conflict" as const)),
      Effect.catch((error) =>
        Effect.succeed<WorktreeAccessReply>(
          error === "NotRepository" || error === "Conflict" ? error : ("Unavailable" as const),
        ),
      ),
      Effect.catchDefect(() => Effect.succeed<WorktreeAccessReply>("Unavailable")),
    )
}

export const installRepositoryAccessBridge = (
  file: string,
  writes: Semaphore.Semaphore,
  run: BridgeRunner,
) => {
  const access = worktreeAccessHandler(file, writes)
  handleBridge(BridgeChannels.worktreeAccess, (payload, sender) => run(access(payload, sender)))
}
