import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect, Schema } from "effect"

import { ConversationState } from "../chat/conversation.ts"
import { Sessions, type SessionThread } from "../sessions/sessions.ts"

// The SDK is independent of the installed protocol. The loader tests check both contracts.
const Id = Schema.String.check(
  Schema.isBetweenLength(1, 512),
  Schema.isTrimmed(),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)

const Cwd = Schema.String.check(
  Schema.isBetweenLength(1, 32_767),
  Schema.isTrimmed(),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)

const scope = {
  plugin: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u), Schema.isMaxLength(120)),
  projectId: Id,
  chatId: Id,
}
const target = { ...scope, agentId: Id, key: Id }

export const WorktreeAccessRequest = Schema.Struct({ ...scope, cwd: Cwd })
export type WorktreeAccessRequest = typeof WorktreeAccessRequest.Type

export const WorktreeAccessReply = Schema.Literals([
  "Available",
  "Cancelled",
  "NotRepository",
  "Conflict",
  "Unavailable",
])
export type WorktreeAccessReply = typeof WorktreeAccessReply.Type

const Revision = Schema.String.check(Schema.isPattern(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u))
const Fingerprint = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u))
const Bases = Schema.Array(Revision).check(Schema.isBetweenLength(1, 16))
const Saved = Schema.Struct({
  revision: Revision,
  base: Revision,
  ref: Id,
  paths: Schema.Array(Id).check(Schema.isMaxLength(64)),
  total: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
})
const Paths = Schema.Array(Id).check(Schema.isMaxLength(64))
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
/** Operations a host may announce. Unknown names from a newer host are ignored. */
export const WorktreeFeature = Schema.Literals([
  "restore",
  "checkpoint",
  "saved-changes",
  "park-ignored",
])
export type WorktreeFeature = typeof WorktreeFeature.Type
const Restored = Schema.Struct({
  saved: Revision,
  from: Revision,
  merged: Schema.Boolean,
  paths: Paths,
  total: Count,
  skipped: Paths,
  skippedTotal: Count,
})
const SavedFile = Schema.Struct({
  path: Id,
  change: Schema.Literals(["added", "modified", "deleted"]),
  binary: Schema.Boolean,
  added: Schema.NullOr(Count),
  removed: Schema.NullOr(Count),
  restorable: Schema.Boolean,
  atHead: Schema.Literals(["saved", "changed", "missing"]),
})
const Parked = Schema.Struct({ path: Cwd, entries: Paths, total: Count })
const SavedView = Schema.Struct({
  revision: Revision,
  base: Revision,
  applies: Schema.Literals(["direct", "merge", "conflict", "contained"]),
  files: Schema.Array(SavedFile).check(Schema.isMaxLength(200)),
  total: Count,
  patch: Schema.String.check(Schema.isMaxLength(262_144)),
  truncated: Schema.Boolean,
})
const Checkpointed = Schema.Struct({
  saved: Schema.NullOr(Saved),
  head: Revision,
  skipped: Paths,
  skippedTotal: Count,
})
const turn = { ...target, turnId: Id }
const Commit = Schema.Struct({
  turnId: Id,
  base: Revision,
  fingerprint: Fingerprint,
  paths: Schema.Array(Id).check(Schema.isBetweenLength(1, 32)),
  revision: Schema.NullOr(Revision),
})

export const WorktreeRequest = Schema.Union([
  Schema.TaggedStruct("Acquire", {
    ...target,
    bases: Schema.optionalKey(Bases),
    restore: Schema.optionalKey(Revision),
  }),
  Schema.TaggedStruct("Release", target),
  Schema.TaggedStruct("Check", target),
  Schema.TaggedStruct("Preflight", target),
  Schema.TaggedStruct("PreviewCommit", { ...turn, base: Revision }),
  Schema.TaggedStruct("Commit", { ...turn, base: Revision, fingerprint: Fingerprint }),
  Schema.TaggedStruct("CommitReceipt", turn),
  Schema.TaggedStruct("Available", target),
  Schema.TaggedStruct("Integrate", { ...scope, key: Id, revision: Revision }),
  Schema.TaggedStruct("Shelve", target),
  Schema.TaggedStruct("Capabilities", scope),
  Schema.TaggedStruct("Checkpoint", target),
  Schema.TaggedStruct("ParkIgnored", target),
  Schema.TaggedStruct("InspectSaved", { ...scope, key: Id, revision: Revision }),
  Schema.TaggedStruct("ListSaved", { ...scope, key: Id }),
  Schema.TaggedStruct("DropSaved", { ...scope, key: Id, revision: Revision }),
])
export type WorktreeRequest = typeof WorktreeRequest.Type

export const WorktreeReply = Schema.Union([
  Schema.TaggedStruct("Ready", {
    cwd: Cwd,
    branch: Id,
    head: Id,
    commit: Schema.optionalKey(Schema.NullOr(Commit)),
    restored: Schema.optionalKey(Restored),
  }),
  Schema.TaggedStruct("Released", {}),
  Schema.TaggedStruct("Available", {}),
  Schema.TaggedStruct("Integrated", { branch: Id, head: Revision }),
  Schema.TaggedStruct("Shelved", { saved: Schema.NullOr(Saved) }),
  Schema.TaggedStruct("Capabilities", { features: Schema.Array(Id).check(Schema.isMaxLength(32)) }),
  Schema.TaggedStruct("Checkpointed", Checkpointed.fields),
  Schema.TaggedStruct("Parked", { parked: Schema.NullOr(Parked) }),
  Schema.TaggedStruct("SavedChanges", SavedView.fields),
  Schema.TaggedStruct("SavedList", { entries: Schema.Array(Saved).check(Schema.isMaxLength(64)) }),
  Schema.TaggedStruct("Dropped", {}),
  Schema.TaggedStruct("Error", {
    code: Schema.Literals([
      "PermissionDenied",
      "Unavailable",
      "Conflict",
      "Dirty",
      "InvalidRequest",
      "Unconfirmed",
      "Diverged",
    ]),
  }),
])
export type WorktreeReply = typeof WorktreeReply.Type

export type WorktreeCommitPreview = Pick<typeof Commit.Type, "base" | "fingerprint" | "paths">
export type WorktreeCommitReceipt = WorktreeCommitPreview & { readonly revision: string }
/** Uncommitted changes saved by the host. `paths` lists at most 64 of the `total` paths. */
export type ShelvedChanges = typeof Saved.Type
/** A save brought into a new checkout by the host. Lists hold at most 64 of their totals. */
export type RestoredChanges = typeof Restored.Type
/** A checkout saved on its branch without removing its files. */
export type CheckpointedChanges = typeof Checkpointed.Type
/** Files ignored by Git moved out of a checkout. `entries` lists at most 64 of `total`. */
export type ParkedFiles = typeof Parked.Type
/** Read-only view of a save, with the text diff of the paths a restore would take. */
export type SavedChangesView = typeof SavedView.Type
export type SavedFile = typeof SavedFile.Type

/** Reuse the same opaque key for the same worktree. Only the host chooses the repository. */
export class Worktrees extends Context.Service<
  Worktrees,
  {
    readonly execute: (request: WorktreeRequest) => Effect.Effect<WorktreeReply>
    readonly requestAccess?: (request: WorktreeAccessRequest) => Effect.Effect<WorktreeAccessReply>
  }
>()("@chatgpt-mod/sdk/Worktrees") {}

/** Check the current plugin's project authorization without opening a Git repository. */
export const worktreesAvailable = (
  projectId: string,
  chatId: string,
): Effect.Effect<boolean, never, Worktrees | PluginContext> =>
  Effect.gen(function* () {
    const plugin = yield* PluginContext
    const { execute } = yield* Worktrees
    const reply = yield* execute({
      _tag: "Available",
      plugin: plugin.id,
      projectId,
      chatId,
      agentId: "available",
      key: "available",
    })
    return reply._tag === "Available"
  })

/** Ask only on an explicit launch. A decision belongs to the same visible root and directory. */
export const requestWorktreeAccess = (
  projectId: string,
  chatId: string,
): Effect.Effect<
  WorktreeAccessReply,
  never,
  Worktrees | Sessions | PluginContext | ConversationState
> =>
  Effect.gen(function* () {
    const plugin = yield* PluginContext
    const { requestAccess } = yield* Worktrees
    const { current } = yield* ConversationState
    const sessions = yield* Sessions
    const active = () => current.get().chatId === chatId
    const matches = (root: SessionThread) =>
      active() &&
      root.id === chatId &&
      root.parentThreadId === null &&
      (root.projectId ?? root.cwd) === projectId

    if (!active() || !Schema.is(Id)(chatId) || !Schema.is(Id)(projectId))
      return "Unavailable" as const
    const root = yield* sessions.read(chatId)
    const { cwd } = root
    const request = { plugin: plugin.id, projectId, chatId, cwd }
    if (!matches(root) || !Schema.is(WorktreeAccessRequest)(request)) return "Unavailable" as const
    const reply = requestAccess ? yield* requestAccess(request) : "Unavailable"
    const stillActive = active()
    const after = yield* sessions.read(chatId)
    return stillActive && matches(after) && after.cwd === cwd ? reply : "Unavailable"
  }).pipe(Effect.orElseSucceed(() => "Unavailable" as const))
