import type { ChatScoped, TurnOrigin } from "@chatgpt-mod/sdk"

import type { BuildProfile } from "../profiles.ts"

/** Flags of a thread/started notification that tell the app's own threads apart. */
export interface StartedThread {
  readonly id: string
  readonly ephemeral?: boolean
  readonly parentThreadId?: string | null
}

/**
 * Tells user chats from the app's auxiliary threads (automatic titles, suggestions, subagents)
 * and which chat an event is about relative to the window (docs/adr/0019). A thread announced by
 * thread/started is classified by its flags; another one is a user chat when the page knows
 * it (on screen, prompted from here, in the sidebar or the recent chats).
 */
export const makeOrigins = (
  doc: Document,
  profile: BuildProfile,
  listed: (chatId: string) => boolean,
) => {
  const threads = new Map<string, TurnOrigin>()
  const prompted = new Set<string>()
  /** A prompt from this window started a new chat that the page does not show yet. */
  let awaitingNew = false
  let adopted: string | null = null
  const known = (chatId: string, activeId: string | null) =>
    chatId === activeId ||
    chatId === adopted ||
    prompted.has(chatId) ||
    profile.chatListed(doc, chatId) ||
    listed(chatId)
  const isActive = (chatId: string | null, activeId: string | null) =>
    chatId === null || chatId === activeId || (activeId === null && chatId === adopted)
  return {
    started: (thread: StartedThread) => {
      const auxiliary = thread.ephemeral === true || (thread.parentThreadId ?? null) !== null
      threads.set(thread.id, auxiliary ? "auxiliary" : "user")
      if (!auxiliary && awaitingNew) {
        adopted = thread.id
        awaitingNew = false
      }
    },
    prompted: (chatId: string | null) => {
      if (chatId === null) awaitingNew = true
      else prompted.add(chatId)
    },
    /** The chat on screen changed: a chat the page now shows needs no adoption. */
    shown: (activeId: string | null) => {
      if (activeId !== null) adopted = null
    },
    /** Origin and window scope of an event about chatId (null = a new chat from here). */
    scope: (chatId: string | null, activeId: string | null): Omit<ChatScoped, "chatId"> => ({
      origin:
        chatId === null
          ? "user"
          : (threads.get(chatId) ?? (known(chatId, activeId) ? "user" : "auxiliary")),
      active: isActive(chatId, activeId),
    }),
  }
}

export type Origins = ReturnType<typeof makeOrigins>
