import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { definePlugin, Workspace } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fixture, receive, startCore } from "../harness.ts"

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

test("the workspace retries its first load until the local client answers, then keeps it", async () => {
  document.body.innerHTML = codex
  const results: Readonly<Record<string, unknown>> = {
    "thread/list": { data: [thread("chat-1", "Fix login")], nextCursor: null },
    "project/list": {
      data: [{ id: "srv-1", name: "Alpha", roots: [{ path: "C:/alpha" }] }],
      nextCursor: null,
    },
  }
  let refusals = 1
  const asked: string[] = []
  Reflect.set(window, "electronBridge", {
    sendMessageFromView: async ({ request }: { readonly request: Request }) => {
      const { id, method } = request
      asked.push(method)
      await Promise.resolve()
      // Before a chat scope exists the page has no local client: the core sees an error reply.
      const refuse = method === "project/list" && refusals-- > 0
      await receive({
        type: "mcp-response",
        hostId: "local",
        message: refuse
          ? { id, error: { message: "Missing local Codex client" } }
          : { id, result: results[method] ?? {} },
      })
    },
  })
  let workspace: Workspace["Service"] | undefined
  const plugin = definePlugin({
    id: "user",
    inject: [Workspace],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        workspace = yield* Workspace
      }),
  })
  const { close } = await startCore([plugin])
  try {
    await waitFor(() => {
      expect(asked.filter((method) => method === "project/list")).toHaveLength(1)
    })
    // Neither an empty project list nor "unsupported" chats while the retry is pending.
    expect(workspace?.chats.get().status).toBe("loading")
    await waitFor(
      () => {
        const chats = workspace?.chats.get()
        expect(
          chats?.status === "ready" ? chats.value.map((chat) => [chat.id, chat.projectId]) : chats,
        ).toEqual([["chat-1", "p-alpha"]])
      },
      { timeout: 3000 },
    )
    const projects = workspace?.projects.get()
    expect(projects?.status === "ready" ? projects.value[0]?.roots : projects).toEqual(["C:/alpha"])
  } finally {
    await close()
  }
})
