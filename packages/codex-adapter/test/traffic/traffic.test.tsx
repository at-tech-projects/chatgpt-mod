import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  AgentSettings,
  AppServer,
  callAppServer,
  Composer,
  Conversation,
  definePlugin,
  Events,
  on,
  transformPrompt,
  Workspace,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { selectProfile } from "../../src/profiles.ts"
import { makeTraffic } from "../../src/traffic/live.ts"
import { fakeBridge, fixture, receive, startCore } from "../harness.ts"

let codex = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  codex = await fixture("26-1201/codex.html")
})
afterEach(() => {
  document.body.replaceChildren()
  Reflect.deleteProperty(window, "electronBridge")
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

type Request = { readonly id: string; readonly method: string; readonly params: unknown }

/** The app's page → main sender: answers the core's requests from `results` (method → result). */
const appServer = (results: Readonly<Record<string, unknown>>) => {
  const requests: Array<Request> = []
  Reflect.set(window, "electronBridge", {
    sendMessageFromView: async (message: { readonly request: Request }) => {
      requests.push(message.request)
      const { id, method } = message.request
      await Promise.resolve()
      await receive({
        type: "mcp-response",
        hostId: "local",
        message: { id, result: results[method] ?? {} },
      })
    },
  })
  return requests
}

test("26.1209 resolves the local client per scope and never replays a rejected write", async () => {
  const legacy = appServer({})
  const { profile } = selectProfile("26.1209.22210")
  const target = document.createElement("main")
  target.dataset["appShellMainSurface"] = ""
  document.body.append(target)
  const show = (clientThreadId: string) => {
    const value = { value: { clientThreadId }, get: () => null, watch: () => null }
    Reflect.set(target, "__reactFiber$test", { tag: 10, memoizedProps: { value } })
    return value
  }
  const calls: unknown[] = []
  const client = {
    V: (scope: unknown, host: string) => ({
      sendRequest: (method: string, params: unknown) => {
        calls.push([scope, host, method, params])
        if (method === "turn/start") return Promise.reject(new Error("private details"))
        return Promise.resolve({ data: [] })
      },
    }),
  }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const traffic = yield* makeTraffic(window, profile, undefined, {
          ids: () => ["Dgwo"],
          exports: (id) => (id === "Dgwo" ? client : undefined),
        })
        const first = show("one")
        expect(yield* traffic.request("thread/list", {})).toEqual({ data: [] })
        const second = show("two")
        const error = yield* Effect.flip(
          Effect.asVoid(traffic.request("turn/start", { threadId: "two" })),
        )
        expect(error.method).toBe("turn/start")
        expect(error.message).not.toContain("private details")
        target.remove()
        yield* Effect.flip(Effect.asVoid(traffic.request("thread/read", {})))
        expect(calls).toEqual([
          [first, "local", "thread/list", {}],
          [second, "local", "turn/start", { threadId: "two" }],
        ])
        expect(legacy).toEqual([])
      }),
    ),
  )
})

const thread = (id: string, name: string) => ({
  id,
  name,
  preview: name,
  projectId: null,
  cwd: "C:/work",
  updatedAt: 1,
  model: "gpt-5",
  reasoningEffort: "high",
  status: { type: "idle" },
})

test("app-server notifications and approval requests become Conversation events and chat state", async () => {
  document.body.innerHTML = codex
  appServer({})
  const seen: Array<string> = []
  const listener = definePlugin({
    id: "listener",
    inject: [Events],
    config: Schema.Struct({}),
    setup: () =>
      Effect.all([
        on(Conversation.TurnStarted, (turn) => {
          seen.push(`started ${turn.chatId}`)
        }),
        on(Conversation.ItemCompleted, ({ item }) => {
          seen.push(`${item.kind} ${item.kind === "agent-message" ? item.text : ""}`)
        }),
        on(Conversation.TurnCompleted, (turn) => {
          seen.push(`${turn.status} ${turn.durationMs ?? 0}`)
        }),
        on(Conversation.ApprovalRequested, (approval) => {
          seen.push(`approve ${approval.kind} ${approval.summary}`)
        }),
      ]),
  })
  const { close } = await startCore([listener])
  try {
    const turn = { id: "turn-9", status: "inProgress", error: null, durationMs: null, items: [] }
    await receive({
      type: "mcp-notification",
      hostId: "local",
      method: "turn/started",
      params: { threadId: "chat-1", turn },
    })
    await receive({
      type: "mcp-notification",
      hostId: "local",
      method: "item/completed",
      params: {
        threadId: "chat-1",
        turnId: "turn-9",
        item: { type: "agentMessage", id: "m", text: "OK" },
      },
    })
    await receive({
      type: "mcp-request",
      hostId: "local",
      request: {
        id: 3,
        method: "item/commandExecution/requestApproval",
        params: { threadId: "chat-1", turnId: "turn-9", command: "rm -rf build" },
      },
    })
    await receive({
      type: "mcp-notification",
      hostId: "other-host",
      method: "turn/started",
      params: { threadId: "elsewhere", turn },
    })
    await receive({
      type: "mcp-notification",
      hostId: "local",
      method: "turn/completed",
      params: { threadId: "chat-1", turn: { ...turn, status: "completed", durationMs: 1200 } },
    })
    await waitFor(() => {
      expect(seen).toEqual([
        "started chat-1",
        "agent-message OK",
        "approve command rm -rf build",
        "completed 1200",
      ])
    })
  } finally {
    await close()
  }
})

test("prompt transforms rewrite the RPC calls carrying prompts, in order, and PromptSubmitted keeps what was typed", async () => {
  document.body.innerHTML = codex
  appServer({})
  const typed: Array<string> = []
  const plugin = definePlugin({
    id: "shortcuts",
    inject: [Composer, Events],
    config: Schema.Struct({}),
    setup: () =>
      Effect.all([
        transformPrompt(({ text }) => text.replaceAll("::d", "2026-12-11")),
        transformPrompt(({ text }) => Effect.succeed(text.toUpperCase())),
        on(Conversation.PromptSubmitted, (prompt) => {
          typed.push(`${prompt.chatId ?? "new"}: ${prompt.text}`)
        }),
      ]),
  })
  const { close } = await startCore([plugin])
  try {
    const { port1, port2 } = new MessageChannel()
    const received: Array<unknown> = []
    port2.addEventListener("message", (event) => {
      received.push(event.data)
    })
    port2.start()
    const message = {
      id: "u1",
      text: "le ::d",
      context: { prompt: "le ::d", roots: [["C:/x"]], none: ["undefined"] },
    }
    port1.postMessage([
      "push",
      ["pipeline", -5, ["sendMessage"], [{ conversationId: "chat-1", message }, ["export", -9]]],
    ])
    port1.postMessage(["pull", 1])
    port1.postMessage([
      "push",
      [
        "pipeline",
        0,
        ["startConversation"],
        [
          {
            input: [
              [
                { type: "text", text: "neuf ::d", text_elements: [[]] },
                { type: "localImage", path: "a.png" },
              ],
            ],
          },
        ],
      ],
    ])
    await waitFor(() => {
      expect(received).toHaveLength(3)
    })
    expect(received).toEqual([
      [
        "push",
        [
          "pipeline",
          -5,
          ["sendMessage"],
          [
            {
              conversationId: "chat-1",
              message: {
                id: "u1",
                text: "LE 2026-12-11",
                context: { prompt: "LE 2026-12-11", roots: [["C:/x"]], none: ["undefined"] },
              },
            },
            ["export", -9],
          ],
        ],
      ],
      ["pull", 1],
      [
        "push",
        [
          "pipeline",
          0,
          ["startConversation"],
          [
            {
              input: [
                [
                  { type: "text", text: "NEUF 2026-12-11", text_elements: [[]] },
                  { type: "localImage", path: "a.png" },
                ],
              ],
            },
          ],
        ],
      ],
    ])
    expect(typed).toEqual(["chat-1: le ::d", "new: neuf ::d"])
    port1.close()
  } finally {
    await close()
  }
})

test("typed requests, workspace data and agent settings go through the app-server", async () => {
  document.body.innerHTML = codex
  const requests = appServer({
    "thread/list": {
      data: [thread("chat-1", "Fix login"), thread("chat-9", "Elsewhere")],
      nextCursor: null,
    },
    "project/list": {
      data: [{ id: "srv-1", name: "Alpha", roots: [{ path: "C:/alpha" }] }],
      nextCursor: null,
    },
    "thread/read": { thread: thread("chat-1", "Fix login") },
    "model/list": { data: [], nextCursor: null },
  })
  let services:
    | { readonly workspace: Workspace["Service"]; readonly agent: AgentSettings["Service"] }
    | undefined
  const plugin = definePlugin({
    id: "user",
    inject: [AppServer, Workspace, AgentSettings],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        services = { workspace: yield* Workspace, agent: yield* AgentSettings }
        const page = yield* callAppServer("thread/list", { limit: 2 })
        expect(page.data.map((entry) => entry.name)).toEqual(["Fix login", "Elsewhere"])
      }),
  })
  const { statuses, close } = await startCore([plugin])
  try {
    expect(statuses[1]?.state).toBe("active")
    await waitFor(() => {
      const chats = services?.workspace.chats.get()
      expect(
        chats?.status === "ready" ? chats.value.map((chat) => [chat.id, chat.projectId]) : chats,
      ).toEqual([
        ["chat-1", "p-alpha"],
        ["chat-9", null],
      ])
    })
    const projects = services?.workspace.projects.get()
    expect(projects?.status === "ready" ? projects.value : projects).toEqual([
      { id: "p-alpha", name: "Alpha", roots: ["C:/alpha"] },
      { id: "p-beta", name: "Bêta", roots: [] },
    ])
    await waitFor(() => {
      expect(services?.agent.current.get().settings?.effort).toBe("high")
    })
    await Effect.runPromise(services?.agent.update({ effort: "low" }) ?? Effect.void)
    expect(requests.find((request) => request.method === "thread/settings/update")?.params).toEqual(
      { threadId: "chat-1", effort: "low" },
    )
    await receive({
      type: "mcp-notification",
      hostId: "local",
      method: "thread/settings/updated",
      params: {
        threadId: "chat-1",
        threadSettings: {
          model: "gpt-5",
          effort: "low",
          serviceTier: "fast",
          approvalPolicy: "on-request",
          sandboxPolicy: { type: "workspaceWrite" },
        },
      },
    })
    expect(services?.agent.current.get().settings).toEqual({
      model: "gpt-5",
      effort: "low",
      speed: "fast",
      approval: "on-request",
      sandbox: "workspaceWrite",
    })
  } finally {
    await close()
  }
})

test("request interception rewrites page → main messages through the preload bridge", async () => {
  document.body.innerHTML = codex
  appServer({})
  const { bridge, interceptors } = fakeBridge()
  const plugin = definePlugin({
    id: "limiter",
    inject: [AppServer],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const server = yield* AppServer
        yield* server.interceptRequests("thread/list", (params) =>
          typeof params === "object" && params !== null ? { ...params, limit: 1 } : params,
        )
      }),
  })
  const { close } = await startCore([plugin], { bridge })
  try {
    const interceptor = interceptors.get("codex_desktop:message-from-view")
    const message = {
      type: "mcp-request",
      hostId: "local",
      request: { id: 1, method: "thread/list", params: { limit: 50 } },
    }
    expect(await interceptor?.(message)).toEqual({
      ...message,
      request: { ...message.request, params: { limit: 1 } },
    })
    const other = { type: "log-message", level: "info" }
    expect(await interceptor?.(other)).toBe(other)
  } finally {
    await close()
  }
})
