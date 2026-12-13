import { expect, test } from "bun:test"

import { SessionError, type SessionEvent, Sessions } from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

test("plugins can inject a scripted service and distinguish a missing handler from success", () => {
  const { service } = makeTestSessions({
    loaded: (pagination) =>
      Effect.succeed({ data: ["child"], nextCursor: pagination?.cursor ?? null }),
    descendants: (ancestorId, options) => {
      expect(ancestorId).toBe("root")
      expect(options?.limit).toBe(1)
      return Effect.succeed({ data: [], nextCursor: "more", backwardsCursor: null })
    },
    steerTurn: (id, turnId, text) => Effect.succeed([id, turnId, text].join("/")),
    collaborationModes: Effect.succeed([{ name: "Plan", mode: "plan", model: null, effort: null }]),
  })
  const plugin = Effect.gen(function* () {
    const sessions = yield* Sessions
    expect((yield* sessions.descendants("root", { limit: 1 })).nextCursor).toBe("more")
    expect(yield* sessions.loaded({ cursor: "next" })).toEqual({
      data: ["child"],
      nextCursor: "next",
    })
    const receipt = yield* sessions.steerTurn("child", "turn", "detail")
    const modes = yield* sessions.collaborationModes
    const error = yield* Effect.flip(sessions.interruptTurn("child", "turn"))
    return { receipt, modes, error }
  })
  const result = Effect.runSync(Effect.provideService(plugin, Sessions, service))
  expect(result.receipt).toBe("child/turn/detail")
  expect(result.modes[0]?.mode).toBe("plan")
  expect(result.error).toBeInstanceOf(SessionError)
  expect(result.error.reason).toBe("unavailable")
})

test("each subscription is scoped independently even for the same listener", () => {
  const { service, emit } = makeTestSessions()
  expect(Effect.runSync(Effect.flip(service.loaded())).reason).toBe("unavailable")
  expect(Effect.runSync(Effect.flip(service.descendants("root"))).reason).toBe("unavailable")
  const seen: string[] = []
  const listen = (event: SessionEvent) => {
    seen.push(event.threadId)
  }
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.onEvent(listen)
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* service.onEvent(listen)
            emit({ kind: "closed", threadId: "A" })
          }),
        )
        emit({ kind: "archived", threadId: "B" })
      }),
    ),
  )
  emit({ kind: "unarchived", threadId: "C" })
  expect(seen).toEqual(["A", "A", "B"])
})
