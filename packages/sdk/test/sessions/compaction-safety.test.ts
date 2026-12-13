import { expect, test } from "bun:test"

import { type SessionEvent, Sessions, watchAutoCompaction } from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Deferred, Effect, type Scope } from "effect"

import { thread, turn } from "../fixtures/agent-fixture.ts"

const usage = (totalTokens: number, turnId = "T", modelContextWindow = 100): SessionEvent => {
  const counts = {
    totalTokens,
    inputTokens: totalTokens,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    reasoningOutputTokens: 0,
  }
  return {
    kind: "token-usage",
    threadId: "A",
    turnId,
    modelContextWindow,
    last: counts,
    total: counts,
  }
}

const done = (turnId: string): SessionEvent => ({ kind: "compacted", threadId: "A", turnId })
const idle: SessionEvent = { kind: "status", threadId: "A", status: { type: "idle" } }

const fixture = (read: Sessions["Service"]["read"] = (id) => Effect.succeed(thread(id))) => {
  const events: string[] = []
  const record = (label: string) =>
    Effect.sync(() => {
      events.push(label)
    })
  const { service, emit } = makeTestSessions({
    read,
    compact: (id) => record("compact " + id),
  })
  const options = {
    chatId: "A",
    threshold: 0.75,
    rearmBelow: 0.55,
    save: (id: string) => record("save " + id),
    resume: (id: string) => record("resume " + id),
  }
  const run = <E>(work: Effect.Effect<void, E, Sessions | Scope.Scope>) =>
    Effect.runPromise(Effect.scoped(Effect.provideService(work, Sessions, service)))
  return { emit, events, options, run }
}

test("concurrent subscriptions share a suspended checkpoint and cancellation releases it", async () => {
  const { emit, events, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>()
      const save = (id: string) => options.save(id).pipe(Effect.andThen(Deferred.await(gate)))
      yield* watchAutoCompaction({ ...options, save })
      yield* watchAutoCompaction({ ...options, save })
      emit(usage(80))
      yield* Effect.yieldNow
      expect(events).toEqual(["save T"])
    }),
  )
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      emit(usage(80))
      yield* Effect.yieldNow
    }),
  )
  expect(events).toEqual(["save T", "save T", "compact A"])
})

test("a replacement subscription keeps hysteresis and cannot release a pending send with a replay", async () => {
  const { emit, events, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      emit(done("first"))
      yield* Effect.yieldNow
    }),
  )
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      emit(usage(55))
      emit(usage(90))
      yield* Effect.yieldNow
      expect(events).toEqual(["resume first"])
      emit(usage(54))
      emit(usage(75))
      yield* Effect.yieldNow
      emit(done("first"))
      emit(usage(20))
      emit(usage(90))
      yield* Effect.yieldNow
      emit(done("second"))
      yield* Effect.yieldNow
    }),
  )
  expect(events).toEqual(["resume first", "save T", "compact A", "resume second"])
})

test("invalid readings never trigger, rearm or release a request", async () => {
  const { emit, events, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      for (const sample of [usage(Infinity), usage(75.5), usage(80, " "), usage(75, "T", 0.1)]) {
        emit(sample)
        yield* Effect.yieldNow
      }
      expect(events).toEqual([])
      emit(usage(75))
      yield* Effect.yieldNow
      emit(done(""))
      emit(usage(0))
      emit(usage(80))
      yield* Effect.yieldNow
      emit(done("confirmed"))
      for (const sample of [usage(-1), usage(1, "T", Infinity), usage(0, ""), usage(0, "T", 0)]) {
        emit(sample)
        emit(usage(95))
        yield* Effect.yieldNow
      }
      expect(events).toEqual(["save T", "compact A", "resume confirmed"])
      emit(usage(0))
      emit(usage(75, "next"))
      yield* Effect.yieldNow
    }),
  )
  expect(events.slice(-2)).toEqual(["save next", "compact A"])
})

test("a late end of turn cannot override an approval or a different active turn", async () => {
  const { emit, events, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      emit({ kind: "turn-started", threadId: "A", turn })
      emit(usage(90, turn.id))
      emit({
        kind: "turn-completed",
        threadId: "A",
        turn: { ...turn, id: "old", status: "completed" },
      })
      emit(idle)
      yield* Effect.yieldNow
      expect(events).toEqual([])
      emit({
        kind: "status",
        threadId: "A",
        status: { type: "active", activeFlags: ["waitingOnApproval"] },
      })
      emit({ kind: "turn-completed", threadId: "A", turn: { ...turn, status: "completed" } })
      yield* Effect.yieldNow
      expect(events).toEqual([])
      emit(idle)
      yield* Effect.yieldNow
    }),
  )
  expect(events).toEqual(["save turn", "compact A"])
})

test.each(["closed", "archived", "deleted"] as const)(
  "late usage after %s cannot launch compaction",
  async (kind) => {
    const { emit, events, options, run } = fixture()
    await run(
      Effect.gen(function* () {
        yield* watchAutoCompaction(options)
        emit(usage(90))
        emit({ kind, threadId: "A" })
        emit(idle)
        emit(usage(90))
        yield* Effect.yieldNow
        expect(events).toEqual([])
        emit({ kind: "started", threadId: "A", thread: thread("A") })
        emit(usage(90, "new"))
        yield* Effect.yieldNow
      }),
    )
    expect(events).toEqual(["save new", "compact A"])
  },
)

test("an event during the final guard invalidates the checked turn even when the guard succeeds", async () => {
  const { emit, events, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction({
        ...options,
        guard: (target, stage) =>
          Effect.sync(() => {
            if (stage === "compact") emit({ kind: "closed", threadId: target.id })
            return true
          }),
      })
      emit(usage(80))
      yield* Effect.yieldNow
    }),
  )
  expect(events).toEqual(["save T"])
})

test("a replacement session cannot use the checkpoint of its predecessor", async () => {
  let reads = 0
  const { emit, events, options, run } = fixture((id) => {
    reads += 1
    return Effect.succeed({ ...thread(id), sessionId: "session-" + String(reads) })
  })
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      emit(usage(80))
      yield* Effect.yieldNow
    }),
  )
  expect(reads).toBe(2)
  expect(events).toEqual(["save T"])
})
