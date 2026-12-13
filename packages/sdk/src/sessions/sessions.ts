import { Context, type Effect, Schema, type Scope } from "effect"

import type { AppServerResults } from "../chat/app-server.ts"
import type { ChatItem } from "../chat/conversation.ts"
import type { SessionGuardOperations } from "./guard-options.ts"

export type SessionStatus =
  | { readonly type: "idle" | "notLoaded" | "systemError" }
  | {
      readonly type: "active"
      readonly activeFlags: readonly ("waitingOnApproval" | "waitingOnUserInput")[]
    }

/** An observed tool call or activity is not proof of a parent-child relationship. */
export type SessionAgentItem =
  | { readonly kind: "agent-dispatch"; readonly id: string }
  | {
      readonly kind: "agent-activity"
      readonly id: string
      readonly activity: "started" | "interacted" | "interrupted" | "completed"
      readonly agentThreadId: string
      readonly agentPath: string
    }
  | {
      readonly kind: "agent-call"
      readonly id: string
      readonly tool:
        | "spawnAgent"
        | "sendInput"
        | "resumeAgent"
        | "wait"
        | "closeAgent"
        | "sendMessage"
        | "followupTask"
        | "interruptAgent"
        | "listAgents"
      readonly status: "inProgress" | "completed" | "failed" | "interrupted"
      readonly senderThreadId: string
      readonly receiverThreadIds: readonly string[]
      readonly agentsStates: Readonly<
        Record<
          string,
          {
            readonly status:
              | "pendingInit"
              | "running"
              | "interrupted"
              | "completed"
              | "errored"
              | "shutdown"
              | "notFound"
            readonly message: string | null
          }
        >
      >
    }

export interface SessionTurn {
  /** Server id used to steer, interrupt or update this turn. */
  readonly id: string
  /** Optional opaque correlation value reported by newer servers. */
  readonly clientTurnId?: string | null
  readonly rootTurnId: string | null
  readonly status: "inProgress" | "completed" | "failed" | "interrupted"
  readonly error: string | null
  readonly startedAt: number | null
  readonly completedAt: number | null
  readonly durationMs: number | null
  readonly itemsView: "notLoaded" | "summary" | "full"
  readonly items: readonly (ChatItem | SessionAgentItem)[]
}

type ThreadSummary = AppServerResults["thread/read"]["thread"]

export interface SessionThread extends ThreadSummary {
  /** Opaque server session id. A subagent can have a different sessionId from its parent. */
  readonly sessionId: string
  /** Only a non-null parentThreadId identifies a subagent. */
  readonly parentThreadId: string | null
  readonly forkedFromId: string | null
  readonly attachedToThreadId?: string | null
  readonly agentRole: string | null
  readonly agentNickname: string | null
  readonly canAcceptDirectInput?: boolean | null
  readonly ephemeral: boolean
  readonly historyMode: "legacy" | "paginated"
  readonly status: SessionStatus
  readonly turns: readonly SessionTurn[]
}

export interface SessionPage<A> {
  readonly data: readonly A[]
  readonly nextCursor: string | null
  readonly backwardsCursor: string | null
}

export interface SessionPagination {
  readonly cursor?: string | null
  readonly limit?: number
}

export interface SessionQuery extends SessionPagination {
  readonly archived?: boolean
  readonly searchTerm?: string
  readonly cwd?: string
  readonly sortKey?: "created_at" | "updated_at" | "recency_at" | "section_position"
  readonly sortDirection?: "asc" | "desc"
}

export interface SessionOptions {
  readonly model?: string
  readonly serviceTier?: string | null
}

export interface SessionMode {
  readonly mode: "plan" | "default"
  readonly model: string
  readonly effort: string | null
}

export interface SessionModePreset {
  readonly name: string
  readonly mode: SessionMode["mode"] | null
  readonly model: string | null
  readonly effort: string | null
}

export interface SessionTurnSettings extends SessionOptions {
  readonly effort?: string
  readonly summary?: "auto" | "concise" | "detailed" | "none"
}

export interface SessionThreadSettings extends SessionTurnSettings {
  /** Experimental. Uses built-in instructions for the chosen mode. */
  readonly collaborationMode?: SessionMode
}

export interface SessionTurnOptions extends SessionThreadSettings {
  readonly serviceTierForTurn?: string
  readonly clientUserMessageId?: string
  /** Attribution only. Does not spawn an agent or change thread ownership. */
  readonly parentTurnId?: string
  readonly rootTurnId?: string
}

export interface SessionHistory {
  readonly thread: SessionThread
  readonly turnsBackwardsCursor: string | null
  readonly itemsBackwardsCursor: string | null
}

export interface SessionTokenCounts {
  readonly totalTokens: number
  readonly inputTokens: number
  readonly cachedInputTokens: number
  readonly cacheWriteInputTokens: number
  readonly outputTokens: number
  readonly reasoningOutputTokens: number
}

export type SessionEvent = { readonly threadId: string } & (
  | { readonly kind: "started"; readonly thread: SessionThread }
  | { readonly kind: "status"; readonly status: SessionStatus }
  | { readonly kind: "archived" | "unarchived" | "closed" | "deleted" | "reverted" }
  | { readonly kind: "compacted"; readonly turnId: string }
  | {
      readonly kind: "token-usage"
      readonly turnId: string
      readonly total: SessionTokenCounts
      readonly last: SessionTokenCounts
      readonly modelContextWindow: number | null
    }
  | { readonly kind: "turn-started" | "turn-completed"; readonly turn: SessionTurn }
  | {
      readonly kind: "turn-error"
      readonly turnId: string
      readonly message: string
      readonly willRetry: boolean
    }
  | {
      readonly kind: "item-started" | "item-completed"
      readonly turnId: string
      readonly item: ChatItem | SessionAgentItem
    }
  | {
      readonly kind: "settings"
      readonly model: string
      readonly effort: string | null
      readonly serviceTier: string | null
      readonly collaborationMode: SessionMode
    }
)

export class SessionError extends Schema.TaggedError<
  SessionError,
  { readonly brand: unique symbol }
>()("SessionError", {
  reason: Schema.Literals(["invalid", "unavailable", "incompatible"]),
  message: Schema.String,
}) {}

type Action<A> = Effect.Effect<A, SessionError>
type ThreadRead = { readonly includeTurns?: boolean }
type ThreadLoad = SessionOptions & { readonly excludeTurns?: boolean }

export const AGENT_PROVISION_PROMPT =
  'Call spawn_agent exactly once to create exactly one child. Pass only the "message" field. Omit fork_context and all optional arguments. ' +
  'Give the child this exact message: "Reply READY only. Do not use any tools or do any work." ' +
  "Use no other tools. End your turn immediately after creation. Do not wait for the child."

/** Explicit thread and turn ids, independent of the visible chat. */
export class Sessions extends Context.Service<
  Sessions,
  SessionGuardOperations & {
    readonly create: (
      options?: SessionOptions & { readonly cwd?: string; readonly ephemeral?: boolean },
    ) => Action<SessionThread>
    /** A host must actually bind this child to the worktree before confirming. */
    readonly bindWorktree?: (agentId: string, cwd: string) => Action<void>
    readonly read: (threadId: string, options?: ThreadRead) => Action<SessionThread>
    readonly list: (options?: SessionQuery) => Action<SessionPage<SessionThread>>
    /** Thread ids currently in memory, including idle threads. */
    readonly loaded: (
      pagination?: SessionPagination,
    ) => Action<Pick<SessionPage<string>, "data" | "nextCursor">>
    /** Direct children only. The server may not expose all subagents in its listings. */
    readonly children: (
      parentThreadId: string,
      options?: SessionQuery,
    ) => Action<SessionPage<SessionThread>>
    /** One page of subagents whose parent chains lead to the requested ancestor. */
    readonly descendants: (
      ancestorId: string,
      options?: SessionQuery,
    ) => Action<SessionPage<SessionThread>>
    readonly resume: (
      threadId: string,
      options?: ThreadLoad,
    ) => Action<SessionHistory & { readonly collaborationMode: SessionMode | null }>
    /** Ephemeral forks require excludeTurns. Omission sets it to true, false is rejected. */
    readonly fork: (
      threadId: string,
      options?: ThreadLoad & { readonly lastTurnId?: string; readonly ephemeral?: boolean },
    ) => Action<SessionThread>
    readonly archive: (threadId: string) => Action<void>
    readonly unarchive: (threadId: string) => Action<SessionThread>
    readonly compact: (threadId: string) => Action<void>
    /** Removes this turn and all later turns from paginated history. Files are unaffected. */
    readonly revert: (threadId: string, beforeTurnId: string) => Action<SessionHistory>
    readonly listTurns: (
      threadId: string,
      options?: SessionPagination & {
        readonly sortDirection?: "asc" | "desc"
        readonly itemsView?: SessionTurn["itemsView"]
      },
    ) => Action<SessionPage<SessionTurn>>
    /** Block work on this chat in this host until the last requesting scope closes. */
    readonly requireDelegation: (threadId: string) => Effect.Effect<void, SessionError, Scope.Scope>
    /** Start the fixed provisioning turn. Its receipt alone does not prove child creation. */
    readonly requestAgent: (threadId: string) => Action<SessionTurn>
    /** Create a direct native child of a strictly reserved parent without starting a parent turn. */
    readonly spawnChild?: (threadId: string) => Action<string>
    readonly startTurn: (
      threadId: string,
      text: string,
      options?: SessionTurnOptions,
    ) => Action<SessionTurn>
    readonly steerTurn: (threadId: string, expectedTurnId: string, text: string) => Action<string>
    readonly interruptTurn: (threadId: string, turnId: string) => Action<void>
    readonly models: (
      options?: SessionPagination & {
        readonly includeHidden?: boolean
        readonly modelProvider?: string
      },
    ) => Action<AppServerResults["model/list"]>
    readonly collaborationModes: Action<readonly SessionModePreset[]>
    readonly updateThreadSettings: (threadId: string, patch: SessionThreadSettings) => Action<void>
    readonly updateTurnSettings: (
      threadId: string,
      turnId: string,
      patch: SessionTurnSettings,
    ) => Action<"applied" | "targetUnavailable">
    /** All observed threads, including auxiliary ones. The scope owns the subscription. */
    readonly onEvent: (
      listener: (event: SessionEvent) => void,
    ) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/Sessions") {}
