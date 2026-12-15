import { afterEach, expect, test } from "bun:test"

import {
  codexHomeSeed,
  type ModelRequest,
  reply,
  rules,
  type ScriptedModel,
  ScriptedModelError,
  startScriptedModel,
} from "../src/index.ts"
import { frames, post, turn } from "./helpers.ts"

const open: ScriptedModel[] = []
afterEach(async () => {
  await Promise.all(open.splice(0).map((model) => model.close()))
})

const answer = async (model: ScriptedModel, text: string) => {
  const response = await post(model, turn(text))
  if (response.status !== 200) return response.status
  const [, done] = await frames(response)
  return JSON.stringify(done?.data["item"])
}
const says = (text: string) => JSON.stringify({ text })
const asks = (text: string) => (request: ModelRequest) => request.text.includes(text)

test("rules answer with the first matching entry, a catch-all rule last", async () => {
  const respond = rules(
    { when: asks("alpha"), reply: reply.text("first") },
    { when: asks("alp"), reply: reply.text("shadowed") },
    { when: asks("echo"), reply: (request) => reply.text(request.items.at(-1)?.text ?? "") },
    { when: () => true, reply: reply.text("fallback") },
  )
  const model = startScriptedModel(respond)
  open.push(model)
  expect(await answer(model, "alpha")).toContain(says("first").slice(1, -1))
  expect(await answer(model, "echo me")).toContain(says("echo me").slice(1, -1))
  expect(await answer(model, "other")).toContain(says("fallback").slice(1, -1))
})

test("rules reject a request that no entry matches by default", async () => {
  const model = startScriptedModel(rules({ when: asks("known"), reply: reply.text("ok") }))
  open.push(model)
  const response = await post(model, turn("something else"))
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({
    error: { message: "No scripted rule matches this request", type: "invalid_request_error" },
  })
})

test("waitFor resolves past and future requests and honours since", async () => {
  const model = startScriptedModel(() => reply.text("ok"))
  open.push(model)
  await post(model, turn("one"))
  expect((await model.waitFor(asks("one"))).text).toBe("one")
  const later = model.waitFor(asks("one"), { since: 1 })
  const future = model.waitFor(asks("two"))
  await post(model, turn("two"))
  expect((await future).text).toBe("two")
  await post(model, turn("one again"))
  expect((await later).text).toBe("one again")
  expect(model.requests().map((request) => request.text)).toEqual(["one", "two", "one again"])
})

test("waitFor fails after its timeout, and when the server closes", async () => {
  const model = startScriptedModel(() => reply.text("ok"))
  const late = await model
    .waitFor(asks("never"), { timeoutMs: 50 })
    .catch((error: unknown) => error)
  expect(late).toBeInstanceOf(ScriptedModelError)
  expect(late).toMatchObject({ message: "No matching model request within 50 ms" })
  const pending = model.waitFor(asks("never")).catch((error: unknown) => error)
  await model.close()
  expect(await pending).toMatchObject({
    _tag: "ScriptedModelError",
    message: "The scripted model was closed",
  })
})

test("waitFor after close fails at once unless a past request matches", async () => {
  const model = startScriptedModel(() => reply.text("ok"))
  await post(model, turn("before"))
  await model.close()
  expect((await model.waitFor(asks("before"))).text).toBe("before")
  const started = performance.now()
  const after = await model.waitFor(asks("never")).catch((error: unknown) => error)
  expect(performance.now() - started).toBeLessThan(1_000)
  expect(after).toBeInstanceOf(ScriptedModelError)
  expect(after).toMatchObject({ message: "The scripted model was closed" })
})

test("a throwing waitFor predicate fails only its own wait", async () => {
  const model = startScriptedModel(() => reply.text("still answered"))
  open.push(model)
  const broken = new TypeError("bad predicate")
  const failing = model
    .waitFor(() => {
      throw broken
    })
    .catch((error: unknown) => error)
  const other = model.waitFor(asks("hello"))
  expect(await answer(model, "hello")).toContain(says("still answered").slice(1, -1))
  const failed = await failing
  expect(failed).toBeInstanceOf(ScriptedModelError)
  expect(failed).toMatchObject({
    message: "The waitFor predicate failed: TypeError: bad predicate",
    cause: broken,
  })
  expect((await other).text).toBe("hello")
  const past = await model
    .waitFor(() => {
      throw broken
    })
    .catch((error: unknown) => error)
  expect(past).toMatchObject({ _tag: "ScriptedModelError", cause: broken })
})

test("codexHomeSeed routes the built-in provider to the loopback server", () => {
  const seed = codexHomeSeed("http://127.0.0.1:4100/v1")
  expect(seed["config.toml"]).toBe(
    [
      'model = "gpt-5.5"',
      'openai_base_url = "http://127.0.0.1:4100/v1"',
      "check_for_update_on_startup = false",
      "",
      "[analytics]",
      "enabled = false",
      "",
      "[feedback]",
      "enabled = false",
      "",
    ].join("\n"),
  )
  expect(JSON.parse(seed["auth.json"])).toEqual({ OPENAI_API_KEY: "sk-local-test" })
  expect(Object.keys(seed).toSorted()).toEqual(["auth.json", "config.toml"])
  expect(codexHomeSeed("http://localhost:1/v1", { model: "other" })["config.toml"]).toStartWith(
    'model = "other"\n',
  )
})

test("codexHomeSeed refuses an address off loopback", () => {
  expect(() => codexHomeSeed("https://api.openai.com/v1")).toThrow(/loopback/u)
  expect(() => codexHomeSeed("http://10.0.0.2:80/v1")).toThrow(/loopback/u)
})
