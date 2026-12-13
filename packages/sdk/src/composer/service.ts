import { Context, Effect } from "effect"
import type { Scope } from "effect"
import { useCallback } from "react"

import { useService } from "../react/react-services.tsx"
import { useScoped } from "../react/scoped.ts"
import { type Readable, useReadable } from "../reactivity/readable.ts"
import type { NewChatHandler } from "./new-chat.ts"

export interface Prompt {
  readonly text: string
  /** Chat the prompt goes to, or null for a new chat. */
  readonly chatId: string | null
}

/** Rewrites a prompt before it is sent. Transforms run in registration order. */
export type PromptTransform = (prompt: Prompt) => string | Effect.Effect<string>

export type Support =
  | { readonly _tag: "Supported" }
  | { readonly _tag: "Unsupported"; readonly reason: string }

/** The message box of the Codex window. */
export class Composer extends Context.Service<
  Composer,
  {
    /** Current draft (plain text), "" when no composer is on screen. */
    readonly draft: Readable<string>
    /** Replaces the draft; false when no composer is on screen. */
    readonly setDraft: (text: string) => Effect.Effect<boolean>
    /** Inserts text at the caret (at the end when the composer is not focused). */
    readonly insert: (text: string) => Effect.Effect<boolean>
    /** Applies `transform` to every prompt sent from now until the scope closes. */
    readonly transformPrompts: (
      transform: PromptTransform,
    ) => Effect.Effect<Support, never, Scope.Scope>
    /**
     * Until the scope closes, sending from the new-chat screen (keyboard shortcut or send
     * button) calls `handler` instead of starting a Codex chat. One holder at a time: a second
     * claim, and builds whose new-chat screen is unknown, answer Unsupported.
     */
    readonly claimNewChat: (handler: NewChatHandler) => Effect.Effect<Support, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/Composer") {}

/** Registers a prompt transform until the plugin stops (inject `Composer`). */
export const transformPrompt = (transform: PromptTransform) =>
  Effect.gen(function* () {
    const composer = yield* Composer
    return yield* composer.transformPrompts(transform)
  })

/** Draft of the composer, with setters (inject `Composer`). */
export const useComposer = () => {
  const composer = useService(Composer)
  const draft = useReadable(composer.draft)
  const setDraft = useCallback(
    (text: string) => Effect.runPromise(composer.setDraft(text)),
    [composer],
  )
  const insert = useCallback((text: string) => Effect.runPromise(composer.insert(text)), [composer])
  return { draft, setDraft, insert }
}

/** Applies `transform` to sent prompts while the component is mounted. */
export const usePromptTransform = (transform: PromptTransform | null) => {
  const composer = useService(Composer)
  useScoped(
    () => (transform === null ? null : composer.transformPrompts(transform)),
    [composer, transform],
  )
}
