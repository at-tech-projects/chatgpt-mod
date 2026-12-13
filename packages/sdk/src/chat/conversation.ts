import { Context, type Effect } from "effect"
import { useSyncExternalStore } from "react"

import type { ApprovalInfo } from "../approvals/approvals.ts"
import type { Support } from "../composer/service.ts"
import { useService } from "../react/react-services.tsx"
import { type ChatScoped, defineChatEvent, defineEvent } from "../reactivity/events.ts"
import { type Readable, useReadable } from "../reactivity/readable.ts"

/** One entry of a chat turn, simplified from the Codex protocol (unknown kinds are "other"). */
export type ChatItem =
  | { readonly kind: "user-message"; readonly id: string; readonly text: string }
  | { readonly kind: "agent-message"; readonly id: string; readonly text: string }
  | { readonly kind: "reasoning"; readonly id: string; readonly summary: string }
  | {
      readonly kind: "command"
      readonly id: string
      /** Complete command as recorded by the host. */
      readonly command: string
      /** Exact input when a single recorded action accounts for the entire wrapper argument. */
      readonly logicalCommand?: string
      readonly status: string
      readonly exitCode: number | null
      readonly output: string | null
    }
  | {
      readonly kind: "file-change"
      readonly id: string
      readonly status: string
      readonly files: ReadonlyArray<string>
    }
  | {
      readonly kind: "tool-call"
      readonly id: string
      readonly tool: string
      readonly server: string | null
      readonly status: string
    }
  | { readonly kind: "other"; readonly id: string; readonly type: string }

export type TurnStatus = "running" | "completed" | "interrupted" | "failed"

export interface TurnInfo extends ChatScoped {
  readonly chatId: string
  readonly turnId: string
  readonly status: TurnStatus
  readonly error: string | null
  readonly durationMs: number | null
}

export interface ItemEvent extends ChatScoped {
  readonly chatId: string
  readonly turnId: string
  readonly item: ChatItem
}

/** A prompt sent from this window's composer (origin "user"). */
export interface PromptInfo extends ChatScoped {
  /** null when the prompt starts a new chat. */
  readonly chatId: string | null
  readonly text: string
  /** Images, files and mentions sent with the text. */
  readonly attachments: number
}

export interface ChatInfo extends ChatScoped {
  readonly chatId: string
  readonly title: string | null
  readonly projectId: string | null
}

export interface DiffInfo extends ChatScoped {
  readonly chatId: string
  readonly turnId: string
  readonly diff: string
}

/** The chat shown in this window changed (null: home, settings, new chat). */
export interface ActiveChatChange {
  readonly chatId: string | null
  readonly previous: string | null
}

/**
 * Codex conversation events (listen with `on(Conversation.TurnCompleted, …)` or `useEvent`,
 * inject `Events`). By default handlers get the turns started by the user in every chat; pass
 * `{ scope: "active" }` for the chat on screen only, `{ auxiliary: true }` for the app's own
 * turns (automatic titles, subagents) too.
 */
export const Conversation = {
  ChatStarted: defineChatEvent<ChatInfo>("codex.chat-started"),
  ChatRenamed: defineChatEvent<ChatInfo>("codex.chat-renamed"),
  PromptSubmitted: defineChatEvent<PromptInfo>("codex.prompt-submitted"),
  TurnStarted: defineChatEvent<TurnInfo>("codex.turn-started"),
  TurnCompleted: defineChatEvent<TurnInfo>("codex.turn-completed"),
  ItemStarted: defineChatEvent<ItemEvent>("codex.item-started"),
  ItemCompleted: defineChatEvent<ItemEvent>("codex.item-completed"),
  DiffUpdated: defineChatEvent<DiffInfo>("codex.diff-updated"),
  /** Observation only; answer with `onApproval`. */
  ApprovalRequested: defineChatEvent<ApprovalInfo>("codex.approval-requested"),
  /** Not filtered: every change of the chat on screen. */
  ActiveChanged: defineEvent<ActiveChatChange>("codex.active-changed"),
} as const

/** State of the chat shown in this window. */
export interface ConversationSnapshot {
  /** Chat on screen, or null (home, settings, new chat). */
  readonly chatId: string | null
  /** A turn of this chat is in progress. */
  readonly running: boolean
  readonly lastTurn: TurnInfo | null
  /** Items of the last turn seen in this session, in order. */
  readonly items: ReadonlyArray<ChatItem>
}

export class ConversationState extends Context.Service<
  ConversationState,
  { readonly current: Readable<ConversationSnapshot> }
>()("@chatgpt-mod/sdk/ConversationState") {}

/** Navigate within this window, without creating a chat, submitting a prompt or touching drafts. */
export class ChatNavigation extends Context.Service<
  ChatNavigation,
  {
    /**
     * Supported only once the destination is on screen. Refuses a stale source. `from: null`
     * leaves the new-chat screen, and only while no chat is on screen.
     */
    readonly open: (target: {
      readonly from: string | null
      readonly to: string
    }) => Effect.Effect<Support>
  }
>()("@chatgpt-mod/sdk/ChatNavigation") {}

/** The chat shown in this window, kept current by the core (inject `ConversationState`). */
export const useConversation = () => useReadable(useService(ConversationState).current)

/** Id of the chat shown in this window, or null (inject `ConversationState`). */
export const useActiveChat = (): string | null => {
  const { current } = useService(ConversationState)
  const read = () => current.get().chatId
  return useSyncExternalStore(current.subscribe, read, read)
}
