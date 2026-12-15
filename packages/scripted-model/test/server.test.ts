import { afterEach, expect, test } from "bun:test"

import { Effect, Schema } from "effect"

import {
  reply,
  type Respond,
  type ScriptedModel,
  scriptedModel,
  startScriptedModel,
} from "../src/index.ts"
import { frames, post, responseId, turn } from "./helpers.ts"

const open: ScriptedModel[] = []
const start = (respond: Respond) => {
  const model = startScriptedModel(respond)
  open.push(model)
  return model
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((model) => model.close()))
})

const errorBody = Schema.decodeUnknownSync(
  Schema.Struct({ error: Schema.Struct({ message: Schema.String, type: Schema.String }) }),
)

test("listens on loopback and streams a text reply as three SSE frames", async () => {
  const model = start(() => reply.text("hello back"))
  expect(model.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v1$/u)
  const response = await post(model, turn("hello"))
  expect(response.status).toBe(200)
  expect(response.headers.get("content-type")).toBe("text/event-stream")
  const [created, done, completed] = await frames(response)
  expect([created?.event, done?.event, completed?.event]).toEqual([
    "response.created",
    "response.output_item.done",
    "response.completed",
  ])
  const item = done?.data["item"]
  expect(item).toMatchObject({
    type: "message",
    role: "assistant",
    content: [{ type: "output_text", text: "hello back" }],
  })
  const response_ = completed?.data["response"]
  expect(response_).toMatchObject({
    status: "completed",
    output: [item],
    usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
  })
  expect(created?.data["response"]).toEqual({ id: responseId(response_).id })
  expect(responseId(response_).id).toStartWith("resp_")
})

test("streams a tool reply as a function call with ids derived from its id", async () => {
  const model = start(() =>
    reply.tool({ id: "a1", namespace: "tools_v1", name: "spawn", arguments: { message: "go" } }),
  )
  const [created, done] = await frames(await post(model, turn("call")))
  expect(created?.data["response"]).toEqual({ id: "resp_a1" })
  expect(done?.data["item"]).toEqual({
    type: "function_call",
    id: "fc_a1",
    namespace: "tools_v1",
    name: "spawn",
    call_id: "call_a1",
    arguments: JSON.stringify({ message: "go" }),
  })
  const plain = start(() => reply.tool({ name: "shell", arguments: '{"cmd":"ls"}' }))
  const [, item] = await frames(await post(plain, turn("call")))
  expect(item?.data["item"]).toMatchObject({ name: "shell", arguments: '{"cmd":"ls"}' })
  expect(item?.data["item"]).not.toHaveProperty("namespace")
})

test("answers 426 to WebSockets, 404 off the route and 400 to invalid bodies", async () => {
  const model = start(() => reply.text("unused"))
  const upgrade = await fetch(model.url + "/responses", { headers: { upgrade: "websocket" } })
  expect(upgrade.status).toBe(426)
  expect((await fetch(model.url + "/responses")).status).toBe(404)
  expect((await post(model, turn("x"), { method: "PUT" })).status).toBe(404)
  expect((await fetch(model.url + "/models", { method: "POST", body: "{}" })).status).toBe(404)
  const invalid = await post(model, "{not json")
  expect(invalid.status).toBe(400)
  expect(await invalid.json()).toEqual({
    error: { message: "Invalid Responses request body", type: "invalid_request_error" },
  })
  expect((await post(model, { input: [] })).status).toBe(400)
  expect(model.requests()).toHaveLength(0)
})

test("exposes the request as flattened items, joined text and unfolded tools", async () => {
  const model = start(() => reply.text(""))
  const body = {
    model: "m",
    input: [
      { type: "message", role: "developer", content: "rules" },
      {
        type: "message",
        role: "user",
        content: [
          { type: "input_text", text: "a" },
          { type: "input_image" },
          { type: "input_text", text: "b" },
        ],
      },
      { type: "function_call", name: "f", call_id: "c", arguments: "{}" },
      { type: "function_call_output", call_id: "c", output: "result" },
      42,
    ],
    tools: [
      { type: "function", name: "shell", parameters: { type: "object" } },
      { type: "namespace", name: "agents", tools: [{ name: "spawn" }, { nameless: true }] },
      { type: "web_search" },
    ],
  }
  await post(model, body)
  const [request] = model.requests()
  expect(request).toEqual({
    model: "m",
    body,
    input: body.input,
    items: [
      { type: "message", role: "developer", text: "rules" },
      { type: "message", role: "user", text: "ab" },
      { type: "function_call", text: "{}" },
      { type: "function_call_output", text: "result" },
      { text: "" },
    ],
    text: "rules\nab\n{}\nresult\n",
    tools: [
      { name: "shell", parameters: { type: "object" } },
      { namespace: "agents", name: "spawn" },
    ],
  })
})

test("rejects with an OpenAI error body, and turns a failing rule into a 500", async () => {
  const limited = start(() => reply.reject(429, "slow down", "rate_limit_error"))
  const response = await post(limited, turn("x"))
  expect(response.status).toBe(429)
  expect(await response.json()).toEqual({
    error: { message: "slow down", type: "rate_limit_error" },
  })
  const failing = start(() => {
    throw new Error("broken rule")
  })
  const failed = await post(failing, turn("x"))
  expect(failed.status).toBe(500)
  expect(await failed.json()).toEqual({
    error: { message: "Scripted model rule failed: Error: broken rule", type: "server_error" },
  })
  expect(failing.requests()).toHaveLength(1)
})

test("turns a reply that cannot be sent into the same JSON 500", async () => {
  const unsendable = [
    reply.reject(99, "bad status"),
    reply.tool({ name: "f", arguments: { n: 1n } }),
    reply.delay(10, reply.reject(99, "late")),
  ]
  const answers = await Promise.all(
    unsendable.map(async (chosen) => {
      const response = await post(
        start(() => chosen),
        turn("x"),
      )
      const { error } = errorBody(await response.json())
      // Keep the error class, which names the cause. Its own message varies with the runtime.
      return [response.status, error.type, error.message.split(":", 2).join(":")]
    }),
  )
  expect(answers).toEqual([
    [500, "server_error", "Scripted model reply failed: RangeError"],
    [500, "server_error", "Scripted model reply failed: TypeError"],
    [500, "server_error", "Scripted model reply failed: RangeError"],
  ])
})

test("a held reply keeps the stream open until closing the server resets it", async () => {
  const model = start(() => reply.hold())
  const response = await post(model, turn("wait"))
  expect(response.headers.get("content-type")).toBe("text/event-stream")
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error("No body")
  const first = await reader.read()
  expect(new TextDecoder().decode(first.value)).toBe(": waiting\n\n")
  const next = reader.read().then(
    () => "ended",
    () => "reset",
  )
  const pending = await Promise.race([next, Bun.sleep(200).then(() => "open")])
  expect(pending).toBe("open")
  await model.close()
  expect(await next).toBe("reset")
})

test("a delayed reply waits before it answers", async () => {
  const model = start(() => Promise.resolve(reply.delay(150, reply.text("late"))))
  const started = performance.now()
  const [, done] = await frames(await post(model, turn("x")))
  expect(performance.now() - started).toBeGreaterThanOrEqual(140)
  expect(done?.data["item"]).toMatchObject({ content: [{ text: "late" }] })
})

test("scriptedModel serves within its scope and stops with it", async () => {
  const url = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const model = yield* scriptedModel(() => reply.text("scoped"))
        const response = yield* Effect.promise(() => post(model, turn("x")))
        expect(response.status).toBe(200)
        return model.url
      }),
    ),
  )
  expect(
    await fetch(url + "/responses", { method: "POST" }).then(
      () => "up",
      () => "down",
    ),
  ).toBe("down")
})
