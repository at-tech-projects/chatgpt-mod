import { afterAll, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  ConversationState,
  definePlugin,
  mount,
  Sessions,
  SessionWorkflow,
  Slots,
  useActiveChat,
  useSessionEvent,
  useWorkflowChange,
} from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Schema } from "effect"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("session and workflow hooks detach on A → B → home and on plugin disposal", async () => {
  const events: string[] = []
  const Monitor = () => {
    const chat = useActiveChat()
    useSessionEvent(chat, (event) => {
      events.push(`${chat}/${event.kind}`)
    })
    useWorkflowChange(chat, (change) => {
      events.push(`${chat}/${change.kind}`)
    })
    return null
  }
  const plugin = definePlugin({
    id: "monitor",
    config: Schema.Struct({}),
    inject: [Slots, ConversationState, Sessions, SessionWorkflow],
    setup: () => mount(Anchors.Window.TitleBar, Monitor),
  })
  const core = testCore()
  const emit = () => {
    for (const threadId of ["A", "B"]) {
      core.sessions.emit({ kind: "archived", threadId })
      core.sessionWorkflow.emit(threadId, { kind: "queue" })
    }
  }
  const host = await core.start(plugin)
  try {
    emit()
    core.showChat("A")
    emit()
    core.showChat("B")
    emit()
    core.showChat(null)
    emit()
    core.showChat("A")
  } finally {
    await host.close()
  }
  emit()
  expect(events).toEqual(["A/archived", "A/queue", "B/archived", "B/queue"])
})
