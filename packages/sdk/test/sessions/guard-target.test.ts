import { expect, test } from "bun:test"

import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

const target = { cwd: "C:/project", model: null }

test("only a new guarded chat comes back from a target, and a bad request never reaches the core", () => {
  const replies = [
    { chatId: "new", status: "guarded", reason: "local" },
    { chatId: "new", status: "blocked", reason: "lost" },
    { chatId: "new", status: "protected", reason: "all clients" },
    { chatId: "", status: "guarded", reason: "local" },
  ] as const
  let next = 0
  const calls: unknown[] = []
  const { service } = makeTestSessions({
    createGuardedAt: (request, options) => {
      calls.push([request, options])
      return Effect.succeed(replies[next++] ?? replies[0])
    },
  })
  const create = service.createGuardedAt
  if (!create) throw new Error("Missing operation")
  expect(Effect.runSync(create(target, { maxConcurrentThreads: 12 })).chatId).toBe("new")
  for (let index = 1; index < replies.length; index++)
    expect(Effect.runSync(Effect.flip(create(target))).reason).toBe("incompatible")
  const invalid = [
    { ...target, cwd: "" },
    { ...target, model: "" },
    { ...target, name: "x".repeat(121) },
  ]
  for (const request of invalid)
    expect(Effect.runSync(Effect.flip(create(request))).reason).toBe("invalid")
  expect(Effect.runSync(Effect.flip(create(target, { maxConcurrentThreads: 0 }))).reason).toBe(
    "invalid",
  )
  expect(calls).toEqual([
    [target, { maxConcurrentThreads: 12 }],
    [target, undefined],
    [target, undefined],
    [target, undefined],
  ])
})

test("a chat already reserved by a plugin is never accepted as the new session", () => {
  const { service } = makeTestSessions({
    createGuardedAt: () => Effect.succeed({ chatId: "A", status: "guarded", reason: "local" }),
    protection: (chatId) => Effect.succeed({ chatId, status: "guarded", reason: "local" }),
  })
  const create = service.createGuardedAt
  if (!create) throw new Error("Missing operation")
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("A")
        const refused = yield* Effect.flip(create(target))
        expect(refused.reason).toBe("incompatible")
      }),
    ),
  )
  expect(Effect.runSync(create(target)).chatId).toBe("A")
})

test("without the capability the operation is absent rather than refusing silently", () => {
  expect(makeTestSessions({}).service.createGuardedAt).toBeUndefined()
})

test("a discussion checks both the original and current reservation before sending", () => {
  const calls: string[] = []
  const { service } = makeTestSessions({
    startGuardedDiscussion: (_, text) => {
      calls.push(text)
      return Effect.die("Unexpected discussion")
    },
  })
  const discuss = service.startGuardedDiscussion
  if (!discuss) throw new Error("Missing discussion")
  const early = discuss("root", "before")
  const { late } = Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("root")
        expect((yield* Effect.flip(early)).reason).toBe("invalid")
        return { late: discuss("root", "during") }
      }),
    ),
  )
  expect(Effect.runSync(Effect.flip(late)).reason).toBe("invalid")
  expect(Effect.runSync(Effect.flip(discuss("root", "  "))).reason).toBe("invalid")
  expect(calls).toEqual([])
})
