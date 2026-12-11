import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  Approval,
  type ApprovalRecord,
  Approvals,
  Conversation,
  definePlugin,
  Events,
  on,
  onApproval,
  type Readable,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fakeBridge, fixture, receive, startCore } from "./harness.ts"

let codex = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  codex = await fixture("codex-26.1201.html")
})
afterEach(() => {
  document.body.replaceChildren()
  Reflect.deleteProperty(window, "electronBridge")
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

/** The app's page → main sender, recording the responses the page sends to the server. */
const appSender = () => {
  const sent: Array<unknown> = []
  Reflect.set(window, "electronBridge", {
    sendMessageFromView: (message: unknown) => {
      const type: unknown =
        typeof message === "object" && message !== null ? Reflect.get(message, "type") : null
      if (type === "mcp-response") sent.push(message)
      return Promise.resolve()
    },
  })
  return sent
}

/** The app's own router: a window listener registered without capture. */
const appRouter = () => {
  const seen: Array<string | number> = []
  const listener = (event: MessageEvent) => {
    const data: unknown = event.data
    const request: unknown =
      typeof data === "object" && data !== null ? Reflect.get(data, "request") : undefined
    const id: unknown =
      typeof request === "object" && request !== null ? Reflect.get(request, "id") : undefined
    if (typeof id === "number") seen.push(id)
  }
  window.addEventListener("message", listener)
  return {
    seen,
    stop: () => {
      window.removeEventListener("message", listener)
    },
  }
}

const serverRequest = (id: number, method: string, params: object) =>
  receive({
    type: "mcp-request",
    hostId: "local",
    request: {
      id,
      method,
      params: { threadId: "chat-1", turnId: "turn-1", itemId: "i", ...params },
    },
  })

const commandRequest = (id: number, command: string) =>
  serverRequest(id, "item/commandExecution/requestApproval", {
    command: `powershell -Command '${command}'`,
    commandActions: [{ type: "unknown", command }],
  })

let log: Readable<ReadonlyArray<ApprovalRecord>> | undefined
const observed: Array<string> = []
const guard = definePlugin({
  id: "guard",
  inject: [Approvals, Events],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      log = (yield* Approvals).log
      yield* on(Conversation.ApprovalRequested, (request) => {
        observed.push(`${request.kind} ${request.summary}`)
      })
      yield* onApproval((request) => {
        if (request.kind === "permissions") return Approval.allowForSession("network ok")
        if (request.kind !== "command") return Approval.ask()
        if (request.command.startsWith("rm")) return Approval.cancel("never")
        return request.command === "echo ok" ? Approval.allow() : Approval.ask()
      })
    }),
})

test("plugins answer approvals in the app's place; ask hands the request to the app unchanged", async () => {
  document.body.innerHTML = codex
  observed.length = 0
  const sent = appSender()
  const { close } = await startCore([guard])
  const router = appRouter()
  try {
    await commandRequest(7, "echo ok")
    await commandRequest(8, "rm -rf build")
    await serverRequest(9, "item/permissions/requestApproval", {
      permissions: { network: { enabled: true }, fileSystem: null },
    })
    await commandRequest(10, "npm install")
    await waitFor(() => {
      expect(sent).toHaveLength(3)
      expect(router.seen).toEqual([10])
    })
    expect(sent).toEqual([
      {
        type: "mcp-response",
        hostId: "local",
        threadId: "chat-1",
        response: { id: 7, result: { decision: "accept" } },
      },
      {
        type: "mcp-response",
        hostId: "local",
        threadId: "chat-1",
        response: { id: 8, result: { decision: "cancel" } },
      },
      {
        type: "mcp-response",
        hostId: "local",
        threadId: "chat-1",
        response: {
          id: 9,
          result: { permissions: { network: { enabled: true } }, scope: "session" },
        },
      },
    ])
    expect(observed).toEqual([
      "command echo ok",
      "command rm -rf build",
      "permissions network",
      "command npm install",
    ])
    expect(
      log?.get().map((record) => [record.request.id, record.outcome, record.decidedBy]),
    ).toEqual([
      ["10", "ask", null],
      ["9", "allow-session", "guard"],
      ["8", "cancel", "guard"],
      ["7", "allow", "guard"],
    ])
  } finally {
    router.stop()
    await close()
  }
})

test("with auto-approval switched off, approvals go to the app and refusals still apply", async () => {
  document.body.innerHTML = codex
  const sent = appSender()
  const { bridge } = fakeBridge()
  const { close } = await startCore([guard], {
    bridge,
    settings: { "codex-adapter": { autoApprove: "false" } },
  })
  const router = appRouter()
  try {
    await commandRequest(11, "echo ok")
    await commandRequest(12, "rm -rf build")
    await waitFor(() => {
      expect(router.seen).toEqual([11])
      expect(sent).toHaveLength(1)
    })
    expect(log?.get()[1]).toMatchObject({ outcome: "ask", note: "auto-approval disabled" })
  } finally {
    router.stop()
    await close()
  }
})

test("without plugin handlers, requests reach the app at once", async () => {
  document.body.innerHTML = codex
  const sent = appSender()
  const { close } = await startCore([])
  const router = appRouter()
  try {
    await commandRequest(13, "echo ok")
    expect(router.seen).toEqual([13])
    expect(sent).toEqual([])
  } finally {
    router.stop()
    await close()
  }
})

test("requests pushed by the main process in the chat state are answered once, in place", async () => {
  document.body.innerHTML = codex
  const sent = appSender()
  const { close } = await startCore([guard])
  const { port1, port2 } = new MessageChannel()
  port1.start()
  try {
    // The page's RPC session posts first: the core starts watching that port.
    port1.postMessage(["pull", 1])
    const request = {
      method: "item/commandExecution/requestApproval",
      id: 2,
      params: {
        threadId: "chat-1",
        turnId: "turn-1",
        itemId: "exec-1",
        command: "pwsh -Command 'rm -rf build'",
        commandActions: [{ type: "unknown", command: "rm -rf build" }],
        availableDecisions: ["accept", "cancel"],
      },
    }
    const push = ["push", ["pipeline", -53, [], [{ summary: {}, requests: [request] }]]]
    port2.postMessage(push)
    port2.postMessage(push)
    await waitFor(() => {
      expect(sent).toHaveLength(1)
    })
    await Effect.runPromise(Effect.sleep("30 millis"))
    expect(sent).toEqual([
      {
        type: "mcp-response",
        hostId: "local",
        threadId: "chat-1",
        response: { id: 2, result: { decision: "cancel" } },
      },
    ])
  } finally {
    port1.close()
    await close()
  }
})
