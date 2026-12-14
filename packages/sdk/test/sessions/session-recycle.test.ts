import { expect, test } from "bun:test"

import {
  AGENT_PROVISION_PROMPT,
  PREVIOUS_AGENT_PROVISION_PROMPTS,
  SessionError,
} from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Deferred, Effect, Fiber } from "effect"

import { turn } from "../fixtures/agent-fixture.ts"

const guarded = { status: "guarded", chatId: "parent", reason: "local" } as const

const host = () => {
  const state = {
    reloads: 0,
    proof: guarded as { status: "guarded" | "blocked"; chatId: string; reason: string },
    guard: "guarded" as "guarded" | "blocked",
    failure: false,
    requests: 0,
  }
  const pending = Deferred.makeUnsafe<boolean>()
  const { service } = makeTestSessions({
    protection: () => Effect.sync(() => ({ ...guarded, status: state.guard })),
    createGuarded: () => Effect.succeed(guarded),
    requestAgent: () =>
      Effect.gen(function* () {
        state.requests++
        yield* Deferred.await(pending)
        return turn
      }),
    recycleGuarded: () =>
      Effect.suspend(() => {
        state.reloads++
        return state.failure
          ? Effect.fail(new SessionError({ reason: "unavailable", message: "uncertain" }))
          : Effect.succeed(state.proof)
      }),
  })
  return { service, state, pending }
}

test("only a reserved root confirmed as guarded can be reloaded", async () => {
  const { service, state } = host()
  const reload = service.recycleGuarded
  if (!reload) throw new Error("Missing reload")
  expect((await Effect.runPromise(Effect.flip(reload("parent")))).reason).toBe("invalid")
  expect((await Effect.runPromise(Effect.flip(reload(" ")))).reason).toBe("invalid")
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        expect((yield* Effect.flip(reload("parent"))).reason).toBe("invalid")
        yield* service.protection("parent")
        expect(yield* reload("parent")).toEqual(guarded)
      }),
    ),
  )
  expect(state.reloads).toBe(1)
  expect(makeTestSessions().service.recycleGuarded).toBeUndefined()
})

test("an agent request in flight postpones the reload, a lost guard stops the next request", async () => {
  const { service, state, pending } = host()
  const reload = service.recycleGuarded
  if (!reload) throw new Error("Missing reload")
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        yield* service.protection("parent")
        const request = yield* Effect.forkChild(service.requestAgent("parent"))
        yield* Effect.yieldNow
        expect(state.requests).toBe(1)
        const postponed = yield* Effect.flip(reload("parent"))
        expect(postponed.reason).toBe("unavailable")
        expect(state.reloads).toBe(0)
        yield* Deferred.succeed(pending, true)
        yield* Fiber.join(request)
        state.proof = { ...guarded, status: "blocked" }
        state.guard = "blocked"
        expect((yield* reload("parent")).status).toBe("blocked")
        expect((yield* Effect.flip(service.requestAgent("parent"))).reason).toBe("invalid")
        expect(state.requests).toBe(1)
        state.proof = guarded
        state.guard = "guarded"
        yield* service.protection("parent")
        yield* service.requestAgent("parent")
        expect(state.requests).toBe(2)
      }),
    ),
  )
})

test("a failed or blocked reload never keeps a guard that the host still confirms blocked", async () => {
  const { service, state, pending } = host()
  const reload = service.recycleGuarded
  if (!reload) throw new Error("Missing reload")
  Effect.runSync(Deferred.succeed(pending, true))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("parent")
        yield* service.protection("parent")
        state.failure = true
        expect((yield* Effect.flip(reload("parent"))).message).toBe("uncertain")
        yield* service.requestAgent("parent")
        state.failure = false
        state.proof = { ...guarded, status: "blocked" }
        expect((yield* reload("parent")).status).toBe("blocked")
        yield* service.requestAgent("parent")
        expect(state.requests).toBe(2)
      }),
    ),
  )
})

test("the fixed request forbids replies to notifications, the previous text stays recognizable", () => {
  expect(AGENT_PROVISION_PROMPT).toContain("subagent_notification")
  expect(AGENT_PROVISION_PROMPT).toContain("End the turn with exactly ✓.")
  expect(PREVIOUS_AGENT_PROVISION_PROMPTS).not.toContain(AGENT_PROVISION_PROMPT)
  // Each version keeps the same fixed request and only changes the closing rule.
  const request = "Call spawn_agent exactly once to create exactly one child."
  for (const prompt of [AGENT_PROVISION_PROMPT, ...PREVIOUS_AGENT_PROVISION_PROMPTS])
    expect(prompt.startsWith(request)).toBe(true)
})
