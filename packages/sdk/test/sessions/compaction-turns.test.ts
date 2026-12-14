import { expect, test } from "bun:test"

import { type SessionError, type SessionEvent, Sessions, watchCompaction } from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect, type Scope } from "effect"

import { thread, turn } from "../fixtures/agent-fixture.ts"

// Some builds report only the start of the compaction item and the end of its turn.
const idle: SessionEvent = { kind: "status", threadId: "A", status: { type: "idle" } }
const done = (turnId: string): SessionEvent => ({ kind: "compacted", threadId: "A", turnId })

const fixture = () => {
  const calls: string[] = []
  const record = (message: string) =>
    Effect.sync(() => {
      calls.push(message)
    })
  const { service, emit } = makeTestSessions({
    read: (id) => Effect.succeed(thread(id)),
    compact: (id) => record(`compact ${id}`),
  })
  const options = {
    chatId: "A",
    threshold: 0.75,
    rearmBelow: 0.55,
    save: (turnId: string) => record(`save ${turnId}`),
    resume: (turnId: string) => record(`resume ${turnId}`),
  }
  const run = (effect: Effect.Effect<void, SessionError, Sessions | Scope.Scope>) =>
    Effect.runPromise(Effect.scoped(Effect.provideService(effect, Sessions, service)))
  return { calls, emit, options, run }
}

const compactionStart = (turnId: string): SessionEvent => ({
  kind: "item-started",
  threadId: "A",
  turnId,
  item: { kind: "other", type: "contextCompaction", id: `item-${turnId}` },
})
const turnEnd = (id: string, status: "completed" | "failed" | "interrupted"): SessionEvent => ({
  kind: "turn-completed",
  threadId: "A",
  turn: { ...turn, id, status },
})

test("the end of a started compaction turn confirms it when no compaction notice follows", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      const controller = yield* watchCompaction(options)
      expect(controller.request("conversion")).toBe(true)
      emit(idle)
      yield* Effect.yieldNow
      expect(controller.status.get()).toBe("pending")
      emit(turnEnd("unrelated", "completed"))
      yield* Effect.yieldNow
      expect(controller.status.get()).toBe("pending")
      emit(compactionStart("native"))
      emit(turnEnd("native", "completed"))
      yield* Effect.yieldNow
      expect(controller.status.get()).toBe("idle")
      expect(calls).toEqual(["save conversion", "compact A", "resume native"])
      emit(done("native"))
      yield* Effect.yieldNow
      expect(calls).toEqual(["save conversion", "compact A", "resume native"])
      expect(controller.request("failing")).toBe(true)
      emit(idle)
      yield* Effect.yieldNow
      emit(compactionStart("broken"))
      emit(turnEnd("broken", "failed"))
      yield* Effect.yieldNow
      expect(controller.status.get()).toBe("idle")
      expect(calls).toEqual([
        "save conversion",
        "compact A",
        "resume native",
        "save failing",
        "compact A",
      ])
    }),
  )
})
