import { makeNewChatClaimState } from "@chatgpt-mod/shared"
import { Effect } from "effect"

import type { Composer, NewChatSubmission, Writable } from "../../index.ts"

const SIMULATED_FOLDER = "/virtual/project"

/** The new-chat screen of the composer double: one holder at a time, as in the core. */
export const fakeNewChat = (draft: Writable<string>) => {
  const state = makeNewChatClaimState<NewChatSubmission>()
  const claimNewChat: Composer["Service"]["claimNewChat"] = (handler) =>
    Effect.acquireRelease(
      Effect.sync(() => state.claim((submission) => Effect.runPromise(handler(submission)))),
      (release) => Effect.sync(() => release?.()),
    ).pipe(
      Effect.map((release) =>
        release === null
          ? ({ _tag: "Unsupported", reason: "Another plugin holds the new chat" } as const)
          : ({ _tag: "Supported" } as const),
      ),
    )
  /**
   * Sends the draft from the new-chat screen: "codex" when no plugin holds it (Codex would start
   * its own chat), otherwise whether this send was accepted. Concurrent sends are ignored.
   */
  const sendNewChat = (target?: Omit<NewChatSubmission, "text">) =>
    state.send(() => {
      const text = draft.get()
      return {
        submission: { cwd: SIMULATED_FOLDER, model: null, ...target, text },
        clear: () => {
          if (draft.get() === text) draft.set("")
        },
      }
    }) ?? Promise.resolve("codex" as const)
  return { claimNewChat, sendNewChat }
}
