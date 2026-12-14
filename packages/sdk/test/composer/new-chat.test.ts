import { afterAll, expect, test } from "bun:test"

import type { NewChatSubmission, Support } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

GlobalRegistrator.register()
const { Composer, definePlugin } = await import("@chatgpt-mod/sdk")
const { testCore } = await import("@chatgpt-mod/sdk/testing")
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the test composer holds new-chat sends exclusively until the plugin unloads", async () => {
  const firstReply = Promise.withResolvers<void>()
  const sent: NewChatSubmission[] = []
  const claims: Support[] = []
  const handler = (submission: NewChatSubmission) => {
    sent.push(submission)
    if (sent.length === 1)
      return Effect.promise(() => firstReply.promise).pipe(
        Effect.andThen(Effect.die("handler failed")),
      )
    return Effect.succeed(sent.length === 3)
  }
  const plugin = definePlugin({
    id: "new-chat-test",
    inject: [Composer],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const composer = yield* Composer
        claims.push(
          yield* composer.claimNewChat(handler),
          yield* Effect.scoped(composer.claimNewChat(handler)),
        )
      }),
  })
  const core = testCore()
  const { close } = await core.start(plugin)
  const { draft, sendNewChat } = core.composer
  const text = "Keep this draft"
  const target = { cwd: "/virtual/notes", model: "test-model" }
  try {
    expect(claims.map(({ _tag }) => _tag)).toEqual(["Supported", "Unsupported"])
    draft.set(text)
    const first = sendNewChat(target)
    expect(await sendNewChat()).toBe(false)
    expect(sent).toEqual([{ ...target, text }])
    expect(draft.get()).toBe(text)

    firstReply.resolve()
    expect(await first).toBe(false)
    expect(draft.get()).toBe(text)
    expect(await sendNewChat()).toBe(false)
    expect(draft.get()).toBe(text)
    expect(await sendNewChat()).toBe(true)
    expect(draft.get()).toBe("")
  } finally {
    firstReply.resolve()
    await close()
    core.dispose()
  }

  draft.set(text)
  expect(await sendNewChat()).toBe("codex")
  expect(draft.get()).toBe(text)
  expect(sent).toHaveLength(3)
})

test("accepted submissions only clear the original text", async () => {
  const pending = Promise.withResolvers<boolean>()
  const core = testCore()
  const { close } = await core.start(
    definePlugin({
      id: "draft-preservation",
      inject: [Composer],
      config: Schema.Struct({}),
      setup: () =>
        Effect.gen(function* () {
          yield* (yield* Composer).claimNewChat(() => Effect.promise(() => pending.promise))
        }),
    }),
  )
  try {
    core.composer.draft.set("Initial message")
    const sent = core.composer.sendNewChat()
    core.composer.draft.set("Another draft")
    pending.resolve(true)
    expect(await sent).toBe(true)
    expect(core.composer.draft.get()).toBe("Another draft")
  } finally {
    pending.resolve(false)
    await close()
    core.dispose()
  }
})
