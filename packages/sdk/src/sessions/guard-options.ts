import { type Effect, Schema } from "effect"

import { Id } from "../agents/agent-scope.ts"
import type { WorktreeRequest } from "../worktrees/worktrees.ts"
import type { SessionError, SessionTurn, SessionTurnOptions } from "./sessions.ts"

/** Per-session request at creation or cold resume. Never changes the global account defaults. */
export const GuardedSessionOptions = Schema.Struct({
  maxConcurrentThreads: Schema.Int.check(Schema.isGreaterThan(0)),
})
export type GuardedSessionOptions = typeof GuardedSessionOptions.Type

export const parseGuardOptions = Schema.decodeUnknownEffect(
  Schema.UndefinedOr(GuardedSessionOptions),
  { onExcessProperty: "error" },
)

/** Where a dedicated chat starts when no source conversation exists (new-chat screen). */
export const GuardedTarget = Schema.Struct({
  /** Absolute folder of the project, the one Codex would give a local chat. */
  cwd: Schema.NonEmptyString,
  /** Model chosen on the screen, null for the Codex default. */
  model: Schema.NullOr(Schema.NonEmptyString),
  /** Title of the chat in the sidebar. */
  name: Schema.optionalKey(
    Schema.NonEmptyString.check(Schema.isTrimmed(), Schema.isMaxLength(120)),
  ),
})
export type GuardedTarget = typeof GuardedTarget.Type

/** Per request, never stored by the SDK. Without a model, the host chooses (automatic). */
export const AgentRequestOptions = Schema.Struct({
  /** A visible coordination model from listCoordinationModels. No fallback when set. */
  coordinationModel: Schema.optionalKey(
    Schema.NonEmptyString.check(Schema.isTrimmed(), Schema.isMaxLength(200)),
  ),
})
export type AgentRequestOptions = typeof AgentRequestOptions.Type

export const parseGuardTarget = Schema.decodeUnknownEffect(GuardedTarget, {
  onExcessProperty: "error",
})

export const Result = Schema.Struct({
  status: Schema.Literals(["protected", "guarded", "blocked"]),
  chatId: Id,
  reason: Schema.String,
  coordinationAvailable: Schema.optionalKey(Schema.Boolean),
})

/** Snapshot only. Never persist this as permission to send work. */
export type SessionProtection = typeof Result.Type

export type Action<A> = Effect.Effect<A, SessionError>
export type WorktreeTurn = (
  target: Extract<WorktreeRequest, { _tag: "Preflight" }>,
  text: string,
  options?: SessionTurnOptions,
) => Action<SessionTurn>

export type GuardOperation = (
  id: string,
  options?: GuardedSessionOptions,
) => Action<SessionProtection>

export type GuardTargetOperation = (
  target: GuardedTarget,
  options?: GuardedSessionOptions,
) => Action<SessionProtection>

export interface SessionGuardOperations {
  /** Recheck the assurance level. Only protected denotes an all-client guarantee. */
  readonly protection: (chatId: string) => Action<SessionProtection>
  /** Explicit creation only. Success identifies a distinct protected chat, refusal keeps the source. */
  readonly createProtected: (chatId: string) => Action<SessionProtection>
  /** Explicit opt-in. The dedicated chat has a local tool guard, not all-client protection. */
  readonly createGuarded?: GuardOperation
  /**
   * Explicit opt-in without a source chat (new-chat screen). Success is always guarded and
   * names a new chat; any refusal fails, since there is no source to keep.
   */
  readonly createGuardedAt?: GuardTargetOperation
  /** User discussion before reservation, on a guarded root with a compatible coordination model. */
  readonly startGuardedDiscussion?: (id: string, text: string) => Action<SessionTurn>
  /** Reapply the same guard at cold load, never silently change a loaded conversation. */
  readonly resumeGuarded?: GuardOperation
  /**
   * Reload a reserved guarded root at rest so that Codex forgets the agents it already created.
   * Children keep running. The host reuses the options it saved for this root and rechecks the
   * guard. A blocked result stops all work on the root until a new check succeeds.
   */
  readonly recycleGuarded?: (chatId: string) => Action<SessionProtection>
  /** Only for a reserved guarded parent and a checkout confirmed by the host. */
  readonly startWorktreeTurn?: WorktreeTurn
  /** Separate capability so an older writable host cannot silently ignore the restriction. */
  readonly startReadOnlyWorktreeTurn?: WorktreeTurn
  /** Visible models able to coordinate a guarded root, in catalog order. */
  readonly listCoordinationModels?: Action<readonly string[]>
}
