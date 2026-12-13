import { Context, type Effect, Schema, type Scope } from "effect"
import { useMemo } from "react"

import { useService } from "../react/react-services.tsx"
import type { TurnRoot } from "./active-turn.ts"

/** A persisted objective belongs to exactly one conversation. */
export const SessionGoal = Schema.Struct({
  threadId: Schema.String,
  objective: Schema.String,
  status: Schema.Literals([
    "active",
    "paused",
    "blocked",
    "usageLimited",
    "budgetLimited",
    "complete",
  ]),
  tokenBudget: Schema.NullOr(Schema.Int),
  tokensUsed: Schema.Int,
  timeUsedSeconds: Schema.Finite,
  createdAt: Schema.Finite,
  updatedAt: Schema.Finite,
})
export type SessionGoal = typeof SessionGoal.Type

export interface GoalChange {
  readonly objective?: string
  readonly status?: "active" | "paused" | "blocked" | "complete"
  readonly tokenBudget?: number | null
}

const NonBlank = Schema.String.check(Schema.isPattern(/\S/u))
export const ReviewScope = Schema.Union([
  Schema.Struct({ type: Schema.Literal("uncommittedChanges") }),
  Schema.Struct({ type: Schema.Literal("baseBranch"), branch: NonBlank }),
  Schema.Struct({
    type: Schema.Literal("commit"),
    sha: NonBlank,
    title: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({ type: Schema.Literal("custom"), instructions: NonBlank }),
])
export type ReviewScope = typeof ReviewScope.Type

export interface PendingPrompt {
  readonly id: string
  readonly clientId: string
  readonly text: string
  /** True for attachments or rich text. Do not lose these by replacing the text. */
  readonly rich: boolean
}

export type WorkflowChange =
  | { readonly kind: "goal"; readonly value: SessionGoal | null }
  | { readonly kind: "queue" }

export class SessionWorkflowError extends Schema.TaggedError<
  SessionWorkflowError,
  { readonly brand: unique symbol }
>()("SessionWorkflowError", {
  reason: Schema.Literals(["invalid", "unavailable", "incompatible"]),
  message: Schema.String,
}) {}

type Action<A> = Effect.Effect<A, SessionWorkflowError>

/** Controls for Codex's own workflow, bound to a stable id even if the user switches chats. */
export interface ChatWorkflow {
  readonly goal: {
    readonly read: () => Action<SessionGoal | null>
    readonly change: (change: GoalChange) => Action<SessionGoal>
    readonly clear: () => Action<boolean>
  }
  readonly queue: {
    readonly list: (
      cursor?: string,
    ) => Action<{ readonly items: readonly PendingPrompt[]; readonly nextCursor: string | null }>
    /** An idle Codex thread may start a submission immediately. This is not a draft. */
    readonly add: (text: string, clientId: string) => Action<PendingPrompt>
    readonly edit: (item: PendingPrompt, text: string) => Action<PendingPrompt>
    readonly remove: (id: string) => Action<boolean>
    readonly reorder: (ids: readonly string[]) => Action<void>
    readonly start: (id: string) => Action<string>
  }
  /** Returns a draft for an approved plan. Does not send it. */
  readonly preparePlan: (markdown: string) => Action<string>
  /** The review receipt identifies the root. The active turn may have a different id. */
  readonly review: (target: ReviewScope) => Action<TurnRoot>
  readonly watch: (
    onChange: (event: WorkflowChange) => void,
  ) => Effect.Effect<void, never, Scope.Scope>
}

export class SessionWorkflow extends Context.Service<
  SessionWorkflow,
  { readonly forChat: (chatId: string) => ChatWorkflow }
>()("@chatgpt-mod/sdk/SessionWorkflow") {}

export const useSessionWorkflow = (chatId: string) => {
  const service = useService(SessionWorkflow)
  return useMemo(() => service.forChat(chatId), [service, chatId])
}
