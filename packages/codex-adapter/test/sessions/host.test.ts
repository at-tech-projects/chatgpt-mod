import { afterAll, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  definePlugin,
  mount,
  type SessionEvent,
  Sessions,
  Slots,
  useSessionEvent,
} from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

import { fakeBridge, fixture, receive, startCore } from "../harness.ts"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  Reflect.deleteProperty(window, "electronBridge")
  await GlobalRegistrator.unregister()
})

const total = {
  totalTokens: 32,
  inputTokens: 24,
  cachedInputTokens: 10,
  cacheWriteInputTokens: 2,
  outputTokens: 8,
  reasoningOutputTokens: 3,
}
const lastWithoutWrites = {
  totalTokens: 7,
  inputTokens: 5,
  cachedInputTokens: 2,
  outputTokens: 2,
  reasoningOutputTokens: 1,
}
const last = { ...lastWithoutWrites, cacheWriteInputTokens: 0 }
const usage = { total, last, modelContextWindow: 8192 }

test("the public session hook filters token usage by thread and exposes the turn id", async () => {
  const seen: SessionEvent[] = []
  const Monitor = () => {
    useSessionEvent("B", (event) => {
      if (event.kind === "token-usage" && event.turnId === "T") seen.push(event)
    })
    return null
  }
  const core = testCore()
  const { close } = await core.start(
    definePlugin({
      id: "token-monitor",
      config: Schema.Struct({}),
      inject: [Sessions, Slots],
      setup: () => mount(Anchors.Window.TitleBar, Monitor),
    }),
  )
  const event = { kind: "token-usage", threadId: "B", turnId: "T", ...usage } as const
  try {
    core.sessions.emit({ ...event, threadId: "A" })
    core.sessions.emit({ ...event, turnId: "other" })
    core.sessions.emit(event)
  } finally {
    await close()
  }
  core.sessions.emit(event)
  expect(seen).toEqual([event])
})

const observer = (seen: string[], tokens: SessionEvent[] = []) =>
  definePlugin({
    id: "session-observer",
    inject: [Sessions],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const sessions = yield* Sessions
        yield* sessions.onEvent((event) => {
          if (event.kind === "status") seen.push(`${event.threadId}/${event.status.type}`)
          if (event.kind === "token-usage") tokens.push(event)
        })
        seen.push(yield* sessions.steerTurn("B", "T", "detail"))
      }),
  })

test("the public test core publishes Sessions and releases the plugin subscription", async () => {
  const seen: string[] = []
  const core = testCore({ sessions: { steerTurn: (_, turnId) => Effect.succeed(turnId) } })
  const { close } = await core.start(observer(seen))
  try {
    core.showChat("A")
    core.sessions.emit({ kind: "status", threadId: "B", status: { type: "idle" } })
  } finally {
    await close()
  }
  core.sessions.emit({ kind: "status", threadId: "B", status: { type: "systemError" } })
  expect(seen).toEqual(["T", "B/idle"])
})

const status = (hostId: string) =>
  receive({
    type: "mcp-notification",
    hostId,
    method: "thread/status/changed",
    params: { threadId: "B", status: { type: "idle" } },
  })

const report = (tokenUsage: unknown, turnId = "T") =>
  receive({
    type: "mcp-notification",
    hostId: "local",
    method: "thread/tokenUsage/updated",
    params: { threadId: "B", turnId, tokenUsage },
  })

const response = (method: string) => {
  if (method === "turn/steer") return { turnId: "T" }
  if (method === "thread/read")
    return {
      thread: {
        id: "chat-1",
        name: null,
        preview: "",
        cwd: "C:/sample",
        updatedAt: 1,
        model: null,
        reasoningEffort: null,
        status: { type: "idle" },
      },
    }
  return { data: [], nextCursor: null }
}

test("the same plugin on the adapter uses local AppServer requests and scoped notifications", async () => {
  document.body.innerHTML = await fixture("codex-26.1201.html")
  const seen: string[] = []
  const steers: unknown[] = []
  type Request = { readonly method: string; readonly id: string; readonly params: unknown }
  Reflect.set(window, "electronBridge", {
    sendMessageFromView: ({ request }: { readonly request: Request }) => {
      const { method, id, params } = request
      if (method === "turn/steer") steers.push(params)
      const data = {
        type: "mcp-response",
        hostId: "local",
        message: { id, result: response(method) },
      }
      window.dispatchEvent(new MessageEvent("message", { data, source: window }))
      return Promise.resolve()
    },
  })
  const tokens: SessionEvent[] = []
  const { close } = await startCore([observer(seen, tokens)], { bridge: fakeBridge().bridge })
  try {
    await status("other")
    await status("local")
    await report(usage)
    await report({ total, last: lastWithoutWrites, modelContextWindow: null }, "T2")
    await report({ ...usage, last: { ...last, inputTokens: -1 } })
    await report({ ...usage, total: { ...total, outputTokens: 0.3 } })
    await report({ ...usage, modelContextWindow: "invalid" })
    await report(usage, "")
  } finally {
    await close()
  }
  await status("local")
  await report(usage)
  expect(tokens).toEqual([
    { kind: "token-usage", threadId: "B", turnId: "T", ...usage },
    { kind: "token-usage", threadId: "B", turnId: "T2", total, last, modelContextWindow: null },
  ])
  expect(steers).toEqual([
    {
      threadId: "B",
      expectedTurnId: "T",
      input: [{ type: "text", text: "detail", text_elements: [] }],
    },
  ])
  expect(seen).toEqual(["T", "B/idle"])
})
