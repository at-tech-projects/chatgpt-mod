import { expect, test } from "bun:test"

import type { CoreBridge } from "@chatgpt-mod/codex-adapter"
import { defineStore, openStorage, PluginContext, Storage } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { makeStorage } from "../../src/projects/storage.ts"
import { fakeBridge } from "../harness.ts"

const scope = { projectId: "project", chatId: "chat" }
const doc = defineStore("history", 1, Schema.String)
const connect = (bridge: CoreBridge | undefined) =>
  Effect.runSync(
    openStorage(scope).pipe(
      Effect.provideService(Storage, makeStorage(bridge)),
      Effect.provideService(PluginContext, {
        id: "demo",
        name: "Demo",
        publish: () => Effect.void,
      }),
    ),
  )

const setup = (reply: (payload: unknown) => unknown) => {
  const { bridge, invoked } = fakeBridge({ private: reply })
  const client = connect({ ...bridge, channels: { ...bridge.channels, storage: "private" } })
  return { client, invoked }
}

test("a missing or old preload cannot silently redirect private data into settings", async () => {
  const { bridge, invoked } = fakeBridge()
  await Promise.all(
    [undefined, bridge].map(async (candidate) => {
      const error = await Effect.runPromise(
        Effect.flip(connect(candidate).compareAndSet(doc, 0, "secret")),
      )
      expect(error.code).toBe("Unsupported")
    }),
  )
  expect(invoked).toEqual([])
})

test("a broken cursor cannot trap the caller on the same page", async () => {
  const { client } = setup(() => ({ _tag: "Page", keys: ["b"], nextCursor: "a" }))
  const result = await Effect.runPromise(Effect.flip(client.list({ after: "a", limit: 1 })))
  expect(result.code).toBe("Unavailable")
})

test("a transaction uses its captured identity and revision once, even on conflict", async () => {
  const replies = [
    { _tag: "Read", entry: { json: '"old"', revision: 7, version: 1 } },
    { _tag: "Error", code: "Conflict" },
  ]
  const { client, invoked } = setup(() => replies.shift())
  const error = await Effect.runPromise(Effect.flip(client.transaction(doc, (old) => old + "!")))
  expect(error.code).toBe("Conflict")
  const target = { plugin: "demo", ...scope, key: "history" }
  expect(invoked).toEqual([
    { channel: "private", payload: { ...target, _tag: "Read" } },
    {
      channel: "private",
      payload: {
        ...target,
        _tag: "CompareAndSet",
        expectedRevision: 7,
        version: 1,
        json: '"old!"',
      },
    },
  ])
})

test.each([
  () => Promise.reject(new Error("secret")),
  () => ({ _tag: "Written", revision: 8 }),
  () => ({ _tag: "Error", code: "secret" }),
  () => ({ _tag: "Read", entry: null }),
])("invalid or ambiguous reply #%# exposes no payload and is never retried", async (reply) => {
  const { client, invoked } = setup(reply)
  const error = await Effect.runPromise(Effect.flip(client.compareAndSet(doc, 0, "secret")))
  expect(error.code).toBe("Unavailable")
  expect(JSON.stringify(error)).not.toContain("secret")
  expect(invoked).toHaveLength(1)
})
