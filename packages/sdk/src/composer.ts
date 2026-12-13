import { Context, Effect } from "effect"
import type { Scope } from "effect"
import { useCallback, useState } from "react"

import { useService } from "./react-services.tsx"
import { type Readable, useReadable } from "./readable.ts"
import { useScoped } from "./scoped.ts"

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

/** What the user sent from the new-chat screen while a plugin holds it. */
export interface NewChatSubmission {
  /** Plain text of the draft, one line per paragraph. Attachments are not included. */
  readonly text: string
  /** Folder of the project chosen on the screen, null outside a local project. */
  readonly cwd: string | null
  /** Model chosen on the screen, null when the build does not tell. */
  readonly model: string | null
}

/**
 * Receives a message instead of Codex. true: the plugin took it and the core clears the draft.
 * false or a failure: nothing was sent and the draft stays as typed.
 */
export type NewChatHandler = (submission: NewChatSubmission) => Effect.Effect<boolean>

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

/**
 * Holds the new-chat screen's send while `handler` is not null and the component is mounted.
 * Returns the support of the current claim, null before it is known. Memoize `handler`: a new
 * function releases the claim and takes it again.
 */
export const useNewChatClaim = (handler: NewChatHandler | null): Support | null => {
  const composer = useService(Composer)
  const [held, setHeld] = useState<{ handler: NewChatHandler; support: Support } | null>(null)
  useScoped(
    () =>
      handler === null
        ? null
        : composer.claimNewChat(handler).pipe(
            Effect.tap((support) =>
              Effect.sync(() => {
                setHeld({ handler, support })
              }),
            ),
          ),
    [composer, handler],
  )
  return held !== null && held.handler === handler ? held.support : null
}
