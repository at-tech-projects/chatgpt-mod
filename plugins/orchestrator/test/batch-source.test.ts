import { expect, test } from "bun:test"

import { Effect } from "effect"

import { fixture, ticket } from "./batch-fixture.ts"

test("the batch reopens existing GitHub work across repository casing changes", async () => {
  const f = fixture()
  const item = ticket("1")
  const original = await Effect.runPromise(f.open(3, { kind: "github", repo: "owner/one" }))
  await Effect.runPromise(original.start([item]))
  const reopened = await Effect.runPromise(f.open(3, { kind: "github", repo: "Owner/One" }))
  expect(await Effect.runPromise(reopened.read)).toMatchObject([{ id: item.id, state: "active" }])
})
