import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { Conversation, definePlugin, Events, on } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fixture, receive, startCore } from "../harness.ts"

let codex = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  codex = await fixture("codex-26.1201.html")
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const turn = (threadId: string, id: string) => ({
  threadId,
  turn: { id, status: "inProgress", error: null, durationMs: null, items: [] },
})

const notify = (method: string, params: unknown) =>
  receive({ type: "mcp-notification", hostId: "local", method, params })

const row = (id: string) =>
  document.querySelector<HTMLElement>(`[data-app-action-sidebar-thread-id="local:${id}"]`)

const started = (id: string, flags: object = {}) =>
  notify("thread/started", {
    thread: { id, name: null, preview: "", projectId: null, cwd: "C:/", updatedAt: 1, ...flags },
  })

test("turn events carry their origin and window scope; on() filters them", async () => {
  document.body.innerHTML = codex
  const lines: Array<string> = []
  const listener = definePlugin({
    id: "listener",
    inject: [Events],
    config: Schema.Struct({}),
    setup: () =>
      Effect.all([
        on(Conversation.TurnStarted, (info) => {
          lines.push(`default ${info.chatId}`)
        }),
        on(
          Conversation.TurnStarted,
          (info) => {
            lines.push(`active ${info.chatId}`)
          },
          { scope: "active" },
        ),
        on(
          Conversation.TurnStarted,
          (info) => {
            lines.push(`all ${info.chatId} ${info.origin}`)
          },
          { auxiliary: true },
        ),
        on(Conversation.ActiveChanged, ({ chatId, previous }) => {
          lines.push(`shown ${chatId ?? "home"} (was ${previous ?? "home"})`)
        }),
      ]),
  })
  const { close } = await startCore([listener])
  try {
    await started("title-1", { ephemeral: true })
    await started("sub-1", { parentThreadId: "chat-1" })
    await notify("turn/started", turn("chat-1", "t1"))
    await notify("turn/started", turn("chat-2", "t2"))
    await notify("turn/started", turn("title-1", "t3"))
    await notify("turn/started", turn("sub-1", "t4"))
    await notify("turn/started", turn("unknown", "t5"))
    act(() => {
      const first = row("chat-1")
      const second = row("chat-2")
      if (first !== null) first.dataset["appActionSidebarThreadActive"] = "false"
      if (second !== null) second.dataset["appActionSidebarThreadActive"] = "true"
    })
    await waitFor(() => {
      expect(lines).toContain("shown chat-2 (was chat-1)")
    })
    expect(lines).toEqual([
      "default chat-1",
      "active chat-1",
      "all chat-1 user",
      "default chat-2",
      "all chat-2 user",
      "all title-1 auxiliary",
      "all sub-1 auxiliary",
      "all unknown auxiliary",
      "shown chat-2 (was chat-1)",
    ])
  } finally {
    await close()
  }
})

test("a chat started from this window is the active chat before the page shows it", async () => {
  document.body.innerHTML = codex
  const lines: Array<string> = []
  const listener = definePlugin({
    id: "listener",
    inject: [Events],
    config: Schema.Struct({}),
    setup: () =>
      on(
        Conversation.TurnStarted,
        (info) => {
          lines.push(info.chatId)
        },
        { scope: "active" },
      ),
  })
  const { close } = await startCore([listener])
  try {
    act(() => {
      const first = row("chat-1")
      if (first !== null) first.dataset["appActionSidebarThreadActive"] = "false"
      const composer = document.querySelector<HTMLElement>("[data-codex-composer]")
      if (composer !== null) composer.dataset["placeholderIsLabel"] = ""
    })
    act(() => {
      const request = {
        id: 1,
        method: "turn/start",
        params: { input: [{ type: "text", text: "hi" }] },
      }
      window.dispatchEvent(
        new CustomEvent("codex-message-from-view", {
          detail: { type: "mcp-request", hostId: "local", request },
        }),
      )
    })
    await started("new-1")
    await notify("turn/started", turn("new-1", "t1"))
    await notify("turn/started", turn("chat-2", "t2"))
    await waitFor(() => {
      expect(lines).toEqual(["new-1"])
    })
  } finally {
    await close()
  }
})
