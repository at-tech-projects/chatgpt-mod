import { Effect } from "effect"
import { act } from "react"

import type { ApprovalRequest } from "../../approvals/approvals.ts"
import { makeApprovalEngine } from "../../approvals/engine.ts"
import {
  type ChatNavigation,
  Conversation,
  type ConversationSnapshot,
} from "../../chat/conversation.ts"
import type { Events, EventType } from "../../reactivity/events.ts"
import type { Writable } from "../../reactivity/readable.ts"

type Emit = <A>(event: EventType<A>, payload: A) => void

/** Approval engine of the test core, with the global switch the core reads from its settings. */
export const testApprovals = (timeout: number) => {
  const switches = { autoApprove: true }
  const engine = makeApprovalEngine({ timeout, autoApprove: () => switches.autoApprove })
  return { engine, switches }
}

export const fakeChatNavigation = (
  conversation: Writable<ConversationSnapshot>,
  events: Events["Service"],
  supported: boolean,
): ChatNavigation["Service"] => ({
  open: ({ from, to }) =>
    Effect.gen(function* () {
      if (!supported || from !== conversation.get().chatId || from === to || !to.trim())
        return { _tag: "Unsupported", reason: "Chat navigation unavailable" } as const
      conversation.set({ chatId: to, running: false, lastTurn: null, items: [] })
      yield* events.emit(Conversation.ActiveChanged, { chatId: to, previous: from })
      return { _tag: "Supported" } as const
    }),
})

/** Test controls for the chat on screen and the approval requests. */
export const chatControls = (
  conversation: Writable<ConversationSnapshot>,
  approvals: ReturnType<typeof testApprovals>,
  emit: Emit,
) => ({
  /** Shows chatId in the window (null: home): updates the state, emits ActiveChanged. */
  showChat: (chatId: string | null) => {
    const previous = conversation.get().chatId
    act(() => {
      conversation.set({ ...conversation.get(), chatId })
    })
    emit(Conversation.ActiveChanged, { chatId, previous })
  },
  /**
   * Sends an approval request to the plugins as the core does (ApprovalRequested, then every
   * handler); resolves with the journaled decision ("ask" = Codex would show its card).
   */
  requestApproval: (request: ApprovalRequest) => {
    emit(Conversation.ApprovalRequested, request)
    return act(() => Effect.runPromise(approvals.engine.decide(request)))
  },
  /** Journal of the approvals decided by plugins, and the global auto-approval switch. */
  approvals: {
    log: approvals.engine.service.log,
    setAutoApprove: (enabled: boolean) => {
      approvals.switches.autoApprove = enabled
    },
  },
})
