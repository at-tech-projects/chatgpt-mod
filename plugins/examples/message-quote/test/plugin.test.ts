import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-message-follow-up"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const message = (messageId: string, role: string) => ({
  messageId,
  role,
  chatId: "c1",
  turnId: "t1",
})

test("only assistant messages get the follow-up button, which prepares the next prompt", async () => {
  const core = testCore({
    instances: { "message.actions": [message("m1", "user"), message("m2", "assistant")] },
  })
  const { close } = await core.start(plugin)
  const [user, assistant] = core.anchors("message.actions")
  expect(user?.querySelector("button")).toBeNull()
  await act(async () => {
    assistant?.querySelector("button")?.click()
    await Promise.resolve()
  })
  expect(core.composer.draft.get()).toBe("Peux-tu détailler ta dernière réponse ? ")
  await close()
})
