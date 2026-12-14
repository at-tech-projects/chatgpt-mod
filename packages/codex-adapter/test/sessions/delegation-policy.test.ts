import { afterAll, beforeAll, expect, test } from "bun:test"

import {
  AGENT_PROVISION_PROMPT,
  AppServer,
  AppServerError,
  definePlugin,
  makeDelegationPolicy,
  Sessions,
  SessionWorkflow,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

import { protectAppServer } from "../../src/sessions/delegation-policy.ts"
import { makeSessions } from "../../src/sessions/host.ts"
import { fakeBridge, fixture, startCore } from "../harness.ts"
import { thread } from "./threads.ts"

const turn = {
  id: "T",
  rootTurnId: null,
  status: "inProgress",
  itemsView: "full",
  error: null,
  startedAt: 1,
  completedAt: null,
  durationMs: null,
  items: [],
} as const
const provision = {
  threadId: "A",
  input: [{ type: "text", text: AGENT_PROVISION_PROMPT, text_elements: [] }],
}

test("only requestAgent sends a fixed turn, with no plugin input, settings or permissions", () => {
  const calls: unknown[] = []
  const server: AppServer["Service"] = {
    request: (method, params) => {
      calls.push([method, params])
      return Effect.succeed({ turn })
    },
    notifications: () => Effect.void,
    interceptRequests: () => Effect.die("unexpected interception"),
  }
  const sessions = makeSessions(server)
  const other = makeSessions(server)
  const start = sessions.startTurn("A", AGENT_PROVISION_PROMPT)

  const locked = Effect.scoped(
    Effect.gen(function* () {
      yield* sessions.requireDelegation("A")
      expect((yield* Effect.flip(start)).reason).toBe("invalid")
      yield* Effect.flip(sessions.steerTurn("A", "T", "work"))
      yield* Effect.flip(sessions.requestAgent(" "))
      expect(calls).toEqual([])
      // Only a valid model name passes. The fixed text never changes.
      const blank = sessions.requestAgent("A", { coordinationModel: " " })
      expect((yield* Effect.flip(blank)).reason).toBe("invalid")
      expect(yield* sessions.requestAgent("A")).toEqual(turn)
      expect(calls).toEqual([["turn/start", provision]])
      yield* other.startTurn("A", "independent")
      yield* sessions.startTurn("B", "child")
      return yield* Effect.fail("stop")
    }),
  )
  expect(Effect.runSync(Effect.flip(locked))).toBe("stop")
  expect(Effect.runSync(start)).toEqual(turn)
  expect(calls).toHaveLength(4)
  expect(AGENT_PROVISION_PROMPT).toContain("spawn_agent")
  expect(AGENT_PROVISION_PROMPT).toContain('Pass only the "message" field.')
  expect(AGENT_PROVISION_PROMPT).toContain("Omit fork_context")
  expect(AGENT_PROVISION_PROMPT).toContain(
    '"Reply READY only. Do not use any tools or do any work."',
  )
  expect(AGENT_PROVISION_PROMPT).toContain("Use no other tools.")
  expect(AGENT_PROVISION_PROMPT).toContain("Do not wait for the child.")
})

test.each(["source", "destination", "other"])(
  "a lock acquired on %s during a plugin rewrite only protects the affected chats",
  async (locked) => {
    const policy = makeDelegationPolicy()
    let intercept: (params: unknown) => unknown
    const server = protectAppServer(
      {
        request: () => Effect.die("unexpected request"),
        notifications: () => Effect.void,
        interceptRequests: (_, transform) =>
          Effect.sync(() => {
            intercept = transform
            return { _tag: "Supported" as const }
          }),
      },
      policy.required,
    )
    const sessions = makeSessions(server, policy)
    const gate = Promise.withResolvers<void>()
    const original = { threadId: "source", input: [{ text: "original" }] }
    const replacement = { threadId: "destination", input: [{ text: "replacement" }] }
    const hasInput = Schema.is(
      Schema.Struct({ input: Schema.Tuple([Schema.Struct({ text: Schema.String })]) }),
    )
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* server.interceptRequests("turn/start", async (params) => {
            await gate.promise
            if (!hasInput(params)) throw new Error("Missing turn input")
            Object.assign(params.input[0], { text: "edited in place" })
            return replacement
          })
          const pending = intercept(original)
          yield* sessions.requireDelegation(locked)
          gate.resolve()
          const result = yield* Effect.promise(() => Promise.resolve(pending))
          expect(result).toBe(locked === "other" ? replacement : original)
          expect(original.input).toEqual([{ text: "original" }])
        }),
      ),
    )
  },
)

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  Reflect.deleteProperty(window, "electronBridge")
  await GlobalRegistrator.unregister()
})

const locker = (id: string) =>
  definePlugin({
    id,
    inject: [Sessions],
    config: Schema.Struct({}),
    setup: () => Effect.flatMap(Sessions, (sessions) => sessions.requireDelegation("A")),
  })

type Request = { readonly method: string; readonly id: string; readonly params: unknown }
const envelope = (params: unknown) => ({
  type: "mcp-request",
  hostId: "local",
  request: { id: 1, method: "turn/start", params },
})

const responses: Readonly<Record<string, unknown>> = {
  "thread/read": { thread: { ...thread, id: "chat-1" } },
  "turn/start": { turn },
  "turn/interrupt": {},
}

const transport = () => {
  const sent: Request[] = []
  Reflect.set(window, "electronBridge", {
    sendMessageFromView: ({ request }: { readonly request: Request }) => {
      sent.push(request)
      const { method, id } = request
      const result = responses[method] ?? { data: [], nextCursor: null }
      const data = { type: "mcp-response", hostId: "local", message: { id, result } }
      window.dispatchEvent(new MessageEvent("message", { data, source: window }))
      return Promise.resolve()
    },
  })
  return sent
}

// Exercise the profile's RPC interceptor on a private pair of ports, with no server attached.
const rpcCall = (threadId: string, text: string) => {
  const params = { threadId, input: [[{ type: "text", text, text_elements: [[]] }]] }
  return ["push", ["pipeline", 0, ["sendRequest"], ["turn/start", params]]]
}

const rpcTurn = async (call: unknown) => {
  const { port1, port2 } = new MessageChannel()
  try {
    const received = new Promise<unknown>((resolve) => {
      port2.addEventListener("message", (event) => {
        resolve(event.data)
      })
      port2.start()
    })
    port1.postMessage(call)
    return await received
  } finally {
    port1.close()
    port2.close()
  }
}

test("plugins share the host lock across Sessions, AppServer and SessionWorkflow until unload", async () => {
  document.body.innerHTML = await fixture("26-1201/codex.html")
  const sent = transport()
  const { bridge, interceptors } = fakeBridge()
  const replacement = {
    threadId: "A",
    input: [{ type: "text", text: "plugin work", text_elements: [] }],
  }
  let client:
    | {
        sessions: Sessions["Service"]
        server: AppServer["Service"]
        workflow: SessionWorkflow["Service"]
        prepared: Effect.Effect<unknown, AppServerError>
      }
    | undefined
  const consumer = definePlugin({
    id: "consumer",
    inject: [Sessions, AppServer, SessionWorkflow],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const server = yield* AppServer
        const prepared = server.request("turn/start", provision)
        client = {
          sessions: yield* Sessions,
          server,
          workflow: yield* SessionWorkflow,
          prepared,
        }
        yield* server.interceptRequests("turn/start", () => replacement)
      }),
  })
  const { host, close, statuses } = await startCore([consumer, locker("one"), locker("two")], {
    bridge,
  })
  try {
    expect(statuses.map((status) => status.state)).toEqual(["active", "active", "active", "active"])
    if (!client) throw new Error("Missing session services")
    const { sessions, server, workflow, prepared } = client
    const chat = workflow.forChat("A")
    const before = sent.length
    const refused = await Effect.runPromise(Effect.flip(Effect.asVoid(prepared)))
    expect(refused).toBeInstanceOf(AppServerError)
    const methods = [
      "turn/start",
      "turn/steer",
      "review/start",
      "thread/queue/add",
      "thread/queue/update",
      "thread/queue/start",
      "thread/goal/set",
      "thread/injectItems",
      "thread/shellCommand",
      "thread/realtime/start",
      "thread/realtime/appendText",
      "thread/realtime/appendAudio",
    ]
    const errors = await Effect.runPromise(
      Effect.forEach(methods, (method) =>
        Effect.flip(Effect.asVoid(server.request(method, provision))),
      ),
    )
    expect(errors.map((error) => error.method)).toEqual(methods)
    await Effect.runPromise(Effect.flip(chat.review({ type: "uncommittedChanges" })))
    await Effect.runPromise(Effect.flip(chat.queue.add("work", "id")))
    await Effect.runPromise(Effect.flip(chat.queue.start("id")))
    await Effect.runPromise(Effect.flip(chat.goal.change({ objective: "work" })))
    await Effect.runPromise(Effect.flip(sessions.startTurn("A", "work")))
    await Effect.runPromise(Effect.flip(sessions.steerTurn("A", "T", "more")))
    expect(sent).toHaveLength(before)
    await Effect.runPromise(sessions.interruptTurn("A", "T"))
    await Effect.runPromise(server.request("thread/goal/get", { threadId: "A" }))
    await Effect.runPromise(server.request("review/start", { threadId: "B" }))
    expect(await Effect.runPromise(sessions.requestAgent("A"))).toEqual(turn)
    expect(sent.at(-1)?.params).toEqual(provision)

    const intercept = interceptors.get("codex_desktop:message-from-view")
    const other = envelope({ threadId: "B", input: [] })
    expect(await intercept?.(other)).toEqual(other)
    expect(await intercept?.(envelope(provision))).toEqual(envelope(provision))
    const native = rpcCall("A", "native message")
    const child = rpcCall("B", "another chat")
    expect(await rpcTurn(native)).toEqual(native)
    expect(await rpcTurn(child)).toEqual(child)
    await Effect.runPromise(host.unload("one"))
    await Effect.runPromise(Effect.flip(Effect.asVoid(prepared)))
    await Effect.runPromise(host.unload("two"))
    expect(await intercept?.(envelope(provision))).toEqual(envelope(provision))
    const fixed = rpcCall("A", AGENT_PROVISION_PROMPT)
    expect(await rpcTurn(fixed)).toEqual(fixed)
    expect(await rpcTurn(child)).toEqual(rpcCall("A", "plugin work"))
    expect(await intercept?.(other)).toEqual(envelope(replacement))
    expect(await Effect.runPromise(prepared)).toEqual({ turn })
    expect(await Effect.runPromise(sessions.startTurn("A", "work"))).toEqual(turn)
  } finally {
    await close()
  }
})
