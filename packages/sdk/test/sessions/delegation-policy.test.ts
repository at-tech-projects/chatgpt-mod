import { expect, test } from "bun:test"

import { AGENT_PROVISION_PROMPT, SessionError } from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { turn } from "../fixtures/agent-fixture.ts"

test("the fake checks delegation at execution and releases only the closing scope's claim", () => {
  const calls: unknown[] = []
  const handlers = {
    startTurn: (id: string, text: string) => {
      calls.push([id, text])
      return Effect.succeed(turn)
    },
    steerTurn: (id: string, turnId: string, text: string) => {
      calls.push([id, turnId, text])
      return Effect.succeed(turnId)
    },
  }
  const { service } = makeTestSessions(handlers)
  const other = makeTestSessions(handlers).service
  const start = service.startTurn("A", "task")
  const lock = service.requireDelegation("A")
  const steer = service.steerTurn("A", "T", "more")
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* lock
        yield* Effect.scoped(lock)
        const error = yield* Effect.flip(start)
        expect(error).toBeInstanceOf(SessionError)
        expect(error.reason).toBe("invalid")
        expect((yield* Effect.flip(steer)).reason).toBe("invalid")
        yield* Effect.flip(service.startTurn("A", AGENT_PROVISION_PROMPT))
        expect(calls).toEqual([])
        expect(yield* service.requestAgent("A")).toEqual(turn)
        yield* service.steerTurn("B", "T", "detail")
        yield* other.startTurn("A", "other host")
      }),
    ),
  )
  expect(Effect.runSync(start)).toEqual(turn)
  expect(Effect.runSync(steer)).toBe("T")
  expect(calls).toEqual([
    ["A", AGENT_PROVISION_PROMPT],
    ["B", "T", "detail"],
    ["A", "other host"],
    ["A", "task"],
    ["A", "T", "more"],
  ])
})

test("the fake accepts a provisioning handler and rejects missing or invalid requests", () => {
  const { service } = makeTestSessions()
  const invalid = Effect.scoped(service.requireDelegation("  "))
  expect(Effect.runSync(Effect.flip(invalid)).reason).toBe("invalid")
  expect(Effect.runSync(Effect.flip(service.requestAgent(""))).reason).toBe("invalid")
  expect(Effect.runSync(Effect.flip(service.requestAgent("A"))).reason).toBe("unavailable")
  const scripted = makeTestSessions({
    requestAgent: (id) => Effect.succeed({ ...turn, id }),
  })
  expect(Effect.runSync(scripted.service.requestAgent("A")).id).toBe("A")
})
