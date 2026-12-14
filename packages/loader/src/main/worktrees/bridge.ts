import { homedir } from "node:os"

import { BridgeChannels, WorktreeReply, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema, Semaphore } from "effect"
import type { WebContents } from "electron"

import { type BridgeRunner, handleBridge } from "../electron/bridge.ts"
import { authorizeWorktreeRoot } from "../projects/authorization.ts"
import { runGit } from "./git.ts"
import { makeWorktreeHandler } from "./worktree.ts"

const handleWorktree = (root: string, request: WorktreeRequest): Effect.Effect<WorktreeReply> =>
  makeWorktreeHandler(homedir(), runGit, { lineEndings: true })(root, request)
export type WorktreeBackend = typeof handleWorktree
const strict = { onExcessProperty: "error" } as const
const unavailable = { _tag: "Error", code: "Unavailable" } as const
const unconfirmed = { _tag: "Error", code: "Unconfirmed" } as const
const worktreeLock = Semaphore.makeUnsafe(1)
const decodeWorktree = Schema.decodeUnknownEffect(WorktreeRequest, strict)
const decodeWorktreeReply = Schema.decodeUnknownEffect(WorktreeReply, strict)
const replies = {
  Acquire: "Ready",
  Release: "Released",
  Check: "Ready",
  Preflight: "Ready",
  PreviewCommit: "Ready",
  Commit: "Ready",
  CommitReceipt: "Ready",
  Available: "Available",
  Integrate: "Integrated",
  Shelve: "Shelved",
  Capabilities: "Capabilities",
  Checkpoint: "Checkpointed",
  ParkIgnored: "Parked",
  InspectSaved: "SavedChanges",
  ListSaved: "SavedList",
  DropSaved: "Dropped",
} as const satisfies Record<WorktreeRequest["_tag"], WorktreeReply["_tag"]>

// A lost read can be repeated. Every other operation may have changed the repository.
const readOnly = new Set<WorktreeRequest["_tag"]>([
  "Check",
  "Preflight",
  "Capabilities",
  "InspectSaved",
  "ListSaved",
])

const worktreeHandler =
  (configFile: string, backend = handleWorktree) =>
  (payload: unknown, sender: WebContents): Effect.Effect<WorktreeReply> =>
    Effect.gen(function* () {
      const request = yield* decodeWorktree(payload).pipe(
        Effect.mapError(() => "InvalidRequest" as const),
      )
      // Recheck the page and the mapping after waiting for other windows.
      const root = yield* authorizeWorktreeRoot(
        configFile,
        sender,
        request.plugin,
        request.projectId,
      )
      if (request._tag === "Available") return { _tag: "Available" } as const
      const expected = replies[request._tag]
      const failure = readOnly.has(request._tag) ? unavailable : unconfirmed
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
  run: BridgeRunner,
  backend?: WorktreeBackend,
) => {
  const worktree = worktreeHandler(file, backend)
  handleBridge(BridgeChannels.worktree, (payload, sender) => run(worktree(payload, sender)))
}
