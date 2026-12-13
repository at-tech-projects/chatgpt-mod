import { expect, test } from "bun:test"

import type { CoreBridge } from "@chatgpt-mod/codex-adapter"
import { openTracker, PluginContext, Trackers } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeTrackers } from "../../src/projects/trackers.ts"
import { fakeBridge } from "../harness.ts"

const source = { kind: "github", repo: "owner/name" } as const
const target = { plugin: "demo", projectId: "project", source }
const input = { title: "Work", body: "Notes", requestId: "r1" }
const ticket = {
  id: "1",
  title: "Work",
  body: "Notes",
  version: "v1",
  state: "open",
  url: "https://github.com/owner/name/issues/1",
} as const

const connect = (bridge: CoreBridge | undefined) =>
  Effect.runSync(
    openTracker(target.projectId, source).pipe(
      Effect.provideService(Trackers, makeTrackers(bridge)),
      Effect.provideService(PluginContext, {
        id: "demo",
        name: "Demo",
        publish: () => Effect.void,
      }),
    ),
  )

const setup = (reply: () => unknown) => {
  const { bridge, invoked } = fakeBridge({ tickets: reply })
  const current = { ...bridge, channels: { ...bridge.channels, tracker: "tickets" } }
  return { client: connect(current), invoked }
}

test("a missing or old preload refuses mutations before sending anything", async () => {
  const { bridge, invoked } = fakeBridge()
  const errors = await Promise.all(
    [undefined, bridge].map((candidate) =>
      Effect.runPromise(Effect.flip(connect(candidate).create(input))),
    ),
  )
  expect(errors.map(({ code }) => code)).toEqual(["Unsupported", "Unsupported"])
  expect(invoked).toEqual([])
})

test("only explicit fields travel over IPC, with captured identity and no URL on update", async () => {
  const replies = [
    { _tag: "Page", tickets: [ticket], nextCursor: "2" },
    { _tag: "Saved", ticket },
    { _tag: "Error", code: "Conflict" },
  ]
  const { client, invoked } = setup(() => replies.shift())
  expect(await Effect.runPromise(client.list())).toEqual({ tickets: [ticket], nextCursor: "2" })
  const supplied = { ...input, plugin: "other", source: { kind: "sqlite" }, extra: "private" }
  expect(await Effect.runPromise(client.create(supplied))).toEqual(ticket)
  expect((await Effect.runPromise(Effect.flip(client.update(ticket)))).code).toBe("Conflict")
  const { url: _url, ...fields } = ticket
  expect(invoked).toEqual([
    { channel: "tickets", payload: { ...target, _tag: "List", cursor: null } },
    { channel: "tickets", payload: { ...target, _tag: "Create", ...input } },
    { channel: "tickets", payload: { ...target, _tag: "Update", ...fields } },
  ])
})

test.each([
  () => Promise.reject(new Error("private")),
  () => ({ _tag: "Error", code: "private" }),
  () => ({ _tag: "Saved", ticket: { ...ticket, id: "2" } }),
  () => ({ _tag: "Saved", ticket: { ...ticket, extra: "private" } }),
  () => ({ _tag: "Page", tickets: [], nextCursor: null }),
])("an ambiguous write #%# never leaks a reply or retries", async (reply) => {
  const { client, invoked } = setup(reply)
  const error = await Effect.runPromise(Effect.flip(client.update(ticket)))
  expect(error.code).toBe("Unconfirmed")
  expect(JSON.stringify(error)).not.toContain("private")
  expect(invoked).toHaveLength(1)
})

test.each([
  () => Promise.reject(new Error("private")),
  () => ({ _tag: "Saved", ticket }),
  () => ({ _tag: "Page", tickets: [ticket], nextCursor: "2" }),
  () => ({ _tag: "Page", tickets: [{ ...ticket, url: "file:///private" }], nextCursor: null }),
])("a failed read or invalid page #%# is unavailable", async (reply) => {
  const { client } = setup(reply)
  const error = await Effect.runPromise(Effect.flip(client.list("2")))
  expect(error.code).toBe("Unavailable")
  expect(JSON.stringify(error)).not.toContain("private")
})
