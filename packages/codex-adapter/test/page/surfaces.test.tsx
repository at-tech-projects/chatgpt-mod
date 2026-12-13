import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  ConversationState,
  definePlugin,
  type MessageActionProps,
  mount,
  Slots,
  useConversation,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fixture, startCore } from "../harness.ts"

let codex = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  codex = await fixture("26-1201/codex.html")
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const Project = ({ projectId }: { readonly projectId: string }) => <i>{`badge ${projectId}`}</i>
const Message = ({ messageId, role, chatId }: MessageActionProps) => (
  <i>{`${role} ${messageId} ${chatId ?? "-"}`}</i>
)
const Title = () => {
  const { chatId } = useConversation()
  return <i>{`chat ${chatId ?? "none"}`}</i>
}
const Tool = () => <i>tool</i>

const mounter = definePlugin({
  id: "mounter",
  inject: [Slots, ConversationState],
  config: Schema.Struct({}),
  setup: () =>
    Effect.all([
      mount(Anchors.Sidebar.ProjectRow, Project),
      mount(Anchors.Message.Actions, Message),
      mount(Anchors.Window.TitleBar, Title),
      mount(Anchors.Composer.Toolbar, Tool),
    ]),
})

/** What chatgpt-mod mounted in `selector`, and whether it comes last. */
const mounted = (selector: string) => {
  const host = document.querySelector(`${selector} > [data-chatgpt-mod-anchor]`)
  return host === null ? null : host.textContent
}

test("anchors with props render once per project row and per message, with their ids", async () => {
  document.body.innerHTML = codex
  const { statuses, close } = await startCore([mounter])
  expect(statuses.map((status) => status.state)).toEqual(["active", "active"])
  try {
    expect(mounted("#alpha-label")).toBe("badge p-alpha")
    expect(mounted("#beta-label")).toBe("badge p-beta")
    expect(mounted("#assistant-actions")).toBe("assistant msg-1 chat-1")
    expect(mounted("#user-actions")).toBe("user user-msg-1 -")
    expect(mounted("#titlebar-controls")).toBe("chat chat-1")
    expect(
      document.querySelector("#titlebar-controls > :first-child[data-chatgpt-mod-anchor]") !== null,
    ).toBe(true)
    expect(mounted("#composer-leading")).toBe("tool")
  } finally {
    await close()
  }
  expect(document.querySelector("[data-chatgpt-mod-anchor]")).toBeNull()
})

test("an instance disappears with its row and the chat on screen follows the sidebar", async () => {
  document.body.innerHTML = codex
  const { close } = await startCore([mounter])
  act(() => {
    document
      .querySelector('[data-app-action-sidebar-project-id="p-beta"]')
      ?.closest("[data-sidebar-project-container-id]")
      ?.remove()
    const first = document.querySelector<HTMLElement>(
      '[data-app-action-sidebar-thread-id="local:chat-1"]',
    )
    if (first !== null) first.dataset["appActionSidebarThreadActive"] = "false"
    const second = document.querySelector<HTMLElement>(
      '[data-app-action-sidebar-thread-id="local:chat-2"]',
    )
    if (second !== null) second.dataset["appActionSidebarThreadActive"] = "true"
  })
  try {
    await waitFor(() => {
      expect(
        document.querySelectorAll('[data-chatgpt-mod-anchor="sidebar.project-row"]'),
      ).toHaveLength(1)
      expect(mounted("#titlebar-controls")).toBe("chat chat-2")
    })
  } finally {
    await close()
  }
})
