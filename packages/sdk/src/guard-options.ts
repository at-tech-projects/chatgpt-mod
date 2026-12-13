import { type Effect, Schema } from "effect"

import { Id } from "./agent-scope.ts"
import type { SessionError, SessionTurn, SessionTurnOptions } from "./sessions.ts"
import type { WorktreeRequest } from "./worktrees.ts"

/** Per-session request at creation or cold resume. Never changes the global account defaults. */
export const GuardedSessionOptions = Schema.Struct({
  maxConcurrentThreads: Schema.Int.check(Schema.isGreaterThan(0)),
})
export type GuardedSessionOptions = typeof GuardedSessionOptions.Type

export const parseGuardOptions = Schema.decodeUnknownEffect(
  Schema.UndefinedOr(GuardedSessionOptions),
  { onExcessProperty: "error" },
)

export const Result = Schema.Struct({
  status: Schema.Literals(["protected", "guarded", "blocked"]),
  chatId: Id,
  reason: Schema.String,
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

export interface SessionGuardOperations {
  /** Recheck the assurance level. Only protected denotes an all-client guarantee. */
  readonly protection: (chatId: string) => Action<SessionProtection>
  /** Explicit creation only. Success identifies a distinct protected chat, refusal keeps the source. */
  readonly createProtected: (chatId: string) => Action<SessionProtection>
  /** Explicit opt-in. The dedicated chat has a local tool guard, not all-client protection. */
  readonly createGuarded?: GuardOperation
  /** Reapply the same guard at cold load, never silently change a loaded conversation. */
  readonly resumeGuarded?: GuardOperation
  /** Only for a reserved guarded parent and a checkout confirmed by the host. */
  readonly startWorktreeTurn?: WorktreeTurn
  /** Separate capability so an older writable host cannot silently ignore the restriction. */
  readonly startReadOnlyWorktreeTurn?: WorktreeTurn
}
