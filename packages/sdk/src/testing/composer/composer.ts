import { Effect } from "effect"
import { act } from "react"

import { type Composer, type PromptTransform, writable } from "../../index.ts"
import { fakeNewChat } from "./new-chat.ts"

/**
 * Composer double: the draft is plain state; `submit` runs the registered prompt transforms and
 * `sendNewChat` sends from the new-chat screen as the core does.
 */
export const fakeComposer = () => {
  const draft = writable("")
  const transforms: Array<PromptTransform> = []
  const { claimNewChat, sendNewChat } = fakeNewChat(draft)
  const service: Composer["Service"] = {
    draft,
    setDraft: (text) =>
      Effect.sync(() => {
        draft.set(text)
        return true
      }),
    insert: (text) =>
      Effect.sync(() => {
        draft.set(draft.get() + text)
        return true
      }),
    transformPrompts: (transform) =>
      Effect.acquireRelease(
        Effect.sync(() => transforms.push(transform)),
        () => Effect.sync(() => transforms.splice(transforms.indexOf(transform), 1)),
      ).pipe(Effect.as({ _tag: "Supported" } as const)),
    claimNewChat,
  }
  /** The text that would be sent for `text`, after every transform. */
  const submit = (text: string, chatId: string | null = null) =>
    Effect.runPromise(
      Effect.reduce(
        transforms,
        () => text,
        (current: string, transform) => {
          const result = transform({ text: current, chatId })
          return typeof result === "string" ? Effect.succeed(result) : result
        },
      ),
    )
  return { service, draft, submit, sendNewChat }
}

/**
 * Composer controls: the draft, `submit(text)` for the prompt after transforms, and
 * `sendNewChat` to send the draft from the new-chat screen (inside act()).
 */
export const composerControls = ({
  draft,
  submit,
  sendNewChat,
}: ReturnType<typeof fakeComposer>) => ({
  draft,
  submit,
  sendNewChat: async (
    ...args: Parameters<typeof sendNewChat>
  ): Promise<Awaited<ReturnType<typeof sendNewChat>>> => {
    let sent: Awaited<ReturnType<typeof sendNewChat>> = "codex"
    await act(async () => {
      sent = await sendNewChat(...args)
    })
    return sent
  },
})
