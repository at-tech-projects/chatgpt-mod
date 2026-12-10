import { Context } from "effect"

import { defineEvent } from "./events.ts"
import { useService } from "./react-services.tsx"
import { type Readable, useReadable } from "./readable.ts"

/** One entry of a chat turn, simplified from the Codex protocol (unknown kinds are "other"). */
export type ChatItem =
  | { readonly kind: "user-message"; readonly id: string; readonly text: string }
  | { readonly kind: "agent-message"; readonly id: string; readonly text: string }
  | { readonly kind: "reasoning"; readonly id: string; readonly summary: string }
  | {
      readonly kind: "command"
      readonly id: string
      readonly command: string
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

export interface TurnInfo {
  readonly chatId: string
  readonly turnId: string
  readonly status: TurnStatus
  readonly error: string | null
  readonly durationMs: number | null
}

export interface ItemEvent {
  readonly chatId: string
  readonly turnId: string
  readonly item: ChatItem
}

export interface PromptInfo {
  /** null when the prompt starts a new chat. */
  readonly chatId: string | null
  readonly text: string
  /** Images, files and mentions sent with the text. */
  readonly attachments: number
}

export interface ApprovalInfo {
  readonly chatId: string
  readonly turnId: string
  readonly kind: "command" | "file-change" | "permissions" | "user-input" | "other"
  /** Command line, reason or question shown to the user. */
  readonly summary: string
}

export interface ChatInfo {
  readonly chatId: string
  readonly title: string | null
  readonly projectId: string | null
}

/**
 * Codex conversation events, emitted by the core for every chat of the app (listen with
 * `on(Conversation.TurnCompleted, …)` or `useEvent`, inject `Events`).
 */
export const Conversation = {
  ChatStarted: defineEvent<ChatInfo>("codex.chat-started"),
  ChatRenamed: defineEvent<ChatInfo>("codex.chat-renamed"),
  PromptSubmitted: defineEvent<PromptInfo>("codex.prompt-submitted"),
  TurnStarted: defineEvent<TurnInfo>("codex.turn-started"),
  TurnCompleted: defineEvent<TurnInfo>("codex.turn-completed"),
  ItemStarted: defineEvent<ItemEvent>("codex.item-started"),
  ItemCompleted: defineEvent<ItemEvent>("codex.item-completed"),
  DiffUpdated: defineEvent<{
    readonly chatId: string
    readonly turnId: string
    readonly diff: string
  }>("codex.diff-updated"),
  ApprovalRequested: defineEvent<ApprovalInfo>("codex.approval-requested"),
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

/** The chat shown in this window, kept current by the core (inject `ConversationState`). */
export const useConversation = () => useReadable(useService(ConversationState).current)
