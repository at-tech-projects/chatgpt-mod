import type { ChatNavigation, Support } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { appContext, type AppRouter } from "../codex-react/fiber.ts"
import type { BuildProfile } from "../profiles.ts"
import { findScope } from "../tabs/native.ts"
import type { ConversationCore } from "./conversation.ts"

type Conversation = Pick<ConversationCore, "current" | "activeChat" | "confirmRoute">
type Target = Parameters<ChatNavigation["Service"]["open"]>[0]

const unavailable: Support = { _tag: "Unsupported", reason: "Chat navigation unavailable" }

const navigate = (
  doc: Document,
  profile: BuildProfile,
  conversation: Conversation,
  router: AppRouter,
  { from, to }: Target,
  path: string,
) =>
  Effect.gen(function* () {
    const source = router.path()
    // The new-chat screen has no chat scope: only its own route identifies it.
    if (
      from === null ? source !== profile.react.routes.home : !isSource(doc, profile, source, from)
    )
      return unavailable
    const read = () =>
      router.path() === path && findScope(doc, profile.tabs)?.id === to ? to : null
    yield* Effect.tryPromise(() => router.navigate(path))
    // React Router may settle before the old chat's panel has unmounted.
    for (;;) {
      const currentPath = router.path()
      if (currentPath !== path && currentPath !== source) return unavailable
      const visible = profile.activeChat(doc)
      if (visible !== null && visible !== from && visible !== to) return unavailable
      if (visible !== from && read() === to) {
        conversation.confirmRoute(read)
        return conversation.current.get().chatId === to
          ? ({ _tag: "Supported" } as const)
          : unavailable
      }
      yield* Effect.sleep("50 millis")
    }
  })

const isSource = (doc: Document, profile: BuildProfile, path: string, chatId: string) => {
  const scope = findScope(doc, profile.tabs)
  return scope !== undefined && profile.react.routes.isSource(path, chatId, scope.id)
}

/** The renderer owns routing. No app-server operation, synthetic click or fallback to home. */
export const makeChatNavigation = (
  doc: Document,
  profile: BuildProfile,
  exact: boolean,
  conversation: Conversation,
): ChatNavigation["Service"] => ({
  open: (target) =>
    Effect.suspend(() => {
      const { from, to } = target
      if (!exact || from === to || conversation.current.get().chatId !== from)
        return Effect.succeed(unavailable)
      const path = profile.react.routes.localChat(to)
      const router = appContext(doc, profile.react.contextElement)?.router
      if (!router || path === null || conversation.activeChat() !== from)
        return Effect.succeed(unavailable)
      return navigate(doc, profile, conversation, router, target, path).pipe(
        Effect.orElseSucceed(() => unavailable),
        Effect.timeoutOrElse({ duration: "5 seconds", orElse: () => Effect.succeed(unavailable) }),
      )
    }),
})
