import { Effect } from "effect"
import { useState } from "react"

import { useService } from "../react/react-services.tsx"
import { useScoped } from "../react/scoped.ts"
import { Composer, type Support } from "./service.ts"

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
