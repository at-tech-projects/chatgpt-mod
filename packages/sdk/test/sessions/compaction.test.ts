import { expect, test } from "bun:test"

import {
  SessionError,
  type SessionEvent,
  Sessions,
  watchAutoCompaction,
  watchCompaction,
} from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Deferred, Effect, type Scope } from "effect"

import { thread, turn } from "../fixtures/agent-fixture.ts"

const counts = (totalTokens: number) => ({
  totalTokens,
  inputTokens: totalTokens - 1,
  cachedInputTokens: 0,
  cacheWriteInputTokens: 0,
  outputTokens: 1,
  reasoningOutputTokens: 0,
})

const usage = (
  tokens: number,
  turnId = "T",
  modelContextWindow: number | null = 100,
): SessionEvent => ({
  kind: "token-usage",
  threadId: "A",
  turnId,
  total: counts(100_000),
  last: counts(tokens),
  modelContextWindow,
})

const done = (turnId: string, threadId = "A"): SessionEvent => ({
  kind: "compacted",
  threadId,
  turnId,
})
const idle: SessionEvent = { kind: "status", threadId: "A", status: { type: "idle" } }
const busy: SessionEvent = {
  kind: "status",
  threadId: "A",
  status: { type: "active", activeFlags: ["waitingOnApproval"] },
}

const fixture = (overrides: Partial<Sessions["Service"]> = {}) => {
  const calls: string[] = []
  const record = (message: string) =>
    Effect.sync(() => {
      calls.push(message)
    })
  const { service, emit } = makeTestSessions({
    read: (id) => Effect.succeed(thread(id)),
    compact: (id) => record(`compact ${id}`),
    ...overrides,
  })
  const options = {
    chatId: "A",
    threshold: 0.75,
    rearmBelow: 0.55,
    save: (turnId: string) => record(`save ${turnId}`),
    resume: (turnId: string) => record(`resume ${turnId}`),
    onError: (error: SessionError | string) =>
      record(typeof error === "string" ? error : error.reason),
  }
  const run = <E>(effect: Effect.Effect<void, E, Sessions | Scope.Scope>) =>
    Effect.runPromise(Effect.scoped(Effect.provideService(effect, Sessions, service)))
  return { calls, emit, options, run }
}

test("the last step drives the threshold, idle gates the save and only confirmation resumes", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      emit({ ...usage(99), threadId: "B" })
      emit(usage(74))
      yield* Effect.yieldNow
      emit(usage(99, "no-window", null))
      yield* Effect.yieldNow
      emit(usage(99, "zero", 0))
      yield* Effect.yieldNow
      emit(busy)
      emit(usage(75))
      yield* Effect.yieldNow
      expect(calls).toEqual([])
      emit(idle)
      yield* Effect.yieldNow
      expect(calls).toEqual(["save T", "compact A"])
      emit(usage(90))
      emit(idle)
      emit(done("native", "B"))
      yield* Effect.yieldNow
      expect(calls).toEqual(["save T", "compact A"])
      emit(done("native"))
      emit(done("native"))
      yield* Effect.yieldNow
      emit(usage(55))
      emit(usage(90, "second"))
      yield* Effect.yieldNow
      expect(calls).toEqual(["save T", "compact A", "resume native"])
      emit(usage(54))
      emit(usage(90, "second"))
      yield* Effect.yieldNow
    }),
  )
  emit(done("after-close"))
  expect(calls).toEqual(["save T", "compact A", "resume native", "save second", "compact A"])
})

test("a native start blocks sending and a late duplicate cannot release a newer request", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      emit({
        kind: "item-started",
        threadId: "A",
        turnId: "native",
        item: { kind: "other", type: "contextCompaction", id: "c" },
      })
      emit(usage(95))
      emit(idle)
      yield* Effect.yieldNow
      expect(calls).toEqual([])
      emit(done("native"))
      yield* Effect.yieldNow
      emit(usage(10))
      emit(usage(80))
      yield* Effect.yieldNow
      emit(done("native"))
      emit(usage(10))
      emit(usage(80))
      yield* Effect.yieldNow
      emit(done("next"))
      yield* Effect.yieldNow
    }),
  )
  expect(calls).toEqual(["resume native", "save T", "compact A", "resume next"])
})

test("a native completion during an asynchronous save invalidates the request before replay", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      const saving = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const resumed = yield* Deferred.make<void>()
      yield* watchAutoCompaction({
        ...options,
        save: (id) =>
          options
            .save(id)
            .pipe(
              Effect.andThen(Deferred.complete(saving, Effect.void)),
              Effect.andThen(Deferred.await(release)),
            ),
        resume: (id) =>
          options
            .resume(id)
            .pipe(Effect.andThen(Deferred.complete(resumed, Effect.void)), Effect.asVoid),
      })
      emit(usage(90))
      yield* Deferred.await(saving)
      emit(done("native"))
      emit(done("native"))
      expect(calls).toEqual(["save T"])
      yield* Deferred.complete(release, Effect.void)
      yield* Deferred.await(resumed)
    }),
  )
  expect(calls).toEqual(["save T", "resume native"])
})

test("duplicate usage and idle signals during a save share one checkpoint", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      const release = yield* Deferred.make<void>()
      yield* watchAutoCompaction({
        ...options,
        save: (id) => options.save(id).pipe(Effect.andThen(Deferred.await(release))),
      })
      emit(usage(80))
      yield* Effect.yieldNow
      expect(calls).toEqual(["save T"])
      emit(usage(80))
      emit(idle)
      yield* Deferred.complete(release, Effect.void)
      yield* Effect.yieldNow
      expect(calls).toEqual(["save T", "compact A"])
    }),
  )
})

test("a missing reply blocks neither another chat nor confirmation and the scope cancels it", async () => {
  const stopped: string[] = []
  const { calls, emit, options, run } = fixture({
    compact: (id) => Effect.never.pipe(Effect.ensuring(Effect.sync(() => stopped.push(id)))),
  })
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      yield* watchAutoCompaction({
        chatId: "B",
        threshold: 0.8,
        save: (id) => options.save(`B/${id}`),
        resume: (id) => options.resume(`B/${id}`),
      })
      emit(usage(80))
      yield* Effect.yieldNow
      emit({ ...usage(80), threadId: "B" })
      yield* Effect.yieldNow
      emit(done("native", "B"))
      yield* Effect.yieldNow
      emit(done("native"))
      yield* Effect.yieldNow
      expect(stopped).toEqual([])
      expect(calls).toEqual(["save T", "save B/T", "resume B/native", "resume native"])
    }),
  )
  expect(stopped.toSorted()).toEqual(["A", "B"])
})

test.each([
  thread("B"),
  { ...thread("A"), status: busy.status },
  { ...thread("A"), turns: [turn] },
])(
  "both reads must prove the correct thread idle with no active turn (case %#)",
  async (unsafe) => {
    let reads = 0
    const { calls, emit, options, run } = fixture({
      read: (id, params) => {
        expect(id).toBe("A")
        expect(params?.includeTurns).toBe(true)
        reads += 1
        return Effect.succeed(reads === 2 ? thread(id) : unsafe)
      },
    })
    await run(
      Effect.gen(function* () {
        yield* watchAutoCompaction(options)
        emit(usage(80))
        yield* Effect.yieldNow
        expect(calls).toEqual([])
        emit({ kind: "turn-completed", threadId: "A", turn: { ...turn, status: "completed" } })
        yield* Effect.yieldNow
      }),
    )
    expect(reads).toBe(3)
    expect(calls).toEqual(["save T"])
  },
)

test("a failed save prevents sending and a failed replay is never repeated for the same turn", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction({
        ...options,
        save: () => Effect.fail("conflict"),
        resume: () => Effect.fail("replay failed"),
      })
      emit(usage(90))
      yield* Effect.yieldNow
      emit(done("compact"))
      emit(done("compact"))
      yield* Effect.yieldNow
    }),
  )
  expect(calls).toEqual(["conflict", "replay failed"])
})

test("two subscriptions share an uncertain send and can still observe its confirmation", async () => {
  let sends = 0
  const { calls, emit, options, run } = fixture({
    compact: () => {
      sends += 1
      return Effect.fail(new SessionError({ reason: "unavailable", message: "lost reply" }))
    },
  })
  await run(
    Effect.gen(function* () {
      yield* watchAutoCompaction(options)
      yield* watchAutoCompaction(options)
      emit(usage(80))
      yield* Effect.yieldNow
      emit(usage(20))
      emit(usage(90))
      emit(idle)
      yield* Effect.yieldNow
      expect(sends).toBe(1)
      expect(calls).toEqual(["save T", "unavailable"])
      emit(done("confirmed"))
      yield* Effect.yieldNow
    }),
  )
  expect(calls).toEqual(["save T", "unavailable", "resume confirmed", "resume confirmed"])
})

test("invalid settings fail before subscribing", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      for (const invalid of [
        { chatId: " " },
        { threshold: 0 },
        { threshold: 1.01 },
        { threshold: Number.NaN },
        { rearmBelow: 0 },
        { rearmBelow: 0.8 },
      ]) {
        const error = yield* Effect.flip(watchAutoCompaction({ ...options, ...invalid }))
        expect(error.reason).toBe("invalid")
      }
      emit(done("ignored"))
      yield* Effect.yieldNow
    }),
  )
  expect(calls).toEqual([])
})

test("explicit requests wait for idle without usage, share pending sends and stop with the scope", async () => {
  const { calls, emit, options, run } = fixture()
  let closed: ((id: string) => boolean) | undefined
  await run(
    Effect.gen(function* () {
      const first = yield* watchCompaction({
        ...options,
        guard: (_, __, explicit) => Effect.succeed(explicit),
      })
      const second = yield* watchCompaction(options)
      closed = first.request
      emit(busy)
      expect(first.request(" ")).toBe(false)
      expect(first.request("operation")).toBe(true)
      expect(first.request("again")).toBe(false)
      expect(first.status.get()).toBe("queued")
      yield* Effect.yieldNow
      expect(calls).toEqual([])
      emit(idle)
      yield* Effect.yieldNow
      expect(first.status.get()).toBe("pending")
      expect(second.request("other")).toBe(false)
      emit(usage(90))
      emit(done("native", "other"))
      yield* Effect.yieldNow
      expect(calls).toEqual(["save operation", "compact A"])
      emit(done("native"))
      emit(done("native"))
      yield* Effect.yieldNow
      expect(first.status.get()).toBe("idle")
      expect(calls).toEqual(["save operation", "compact A", "resume native", "resume native"])
    }),
  )
  expect(closed?.("late")).toBe(false)
})

test("a busy read defers an explicit request and a lost acknowledgement keeps it pending", async () => {
  let active = true
  const { calls, emit, options, run } = fixture({
    read: (id) => Effect.succeed({ ...thread(id), turns: active ? [turn] : [] }),
    compact: () => Effect.fail(new SessionError({ reason: "unavailable", message: "lost" })),
  })
  await run(
    Effect.gen(function* () {
      const controller = yield* watchCompaction(options)
      expect(controller.request("explicit")).toBe(true)
      yield* Effect.yieldNow
      expect(controller.status.get()).toBe("queued")
      expect(calls).toEqual([])
      active = false
      emit(idle)
      yield* Effect.yieldNow
      expect(calls).toEqual(["save explicit", "unavailable"])
      expect(controller.status.get()).toBe("pending")
      expect(controller.request("repeat")).toBe(false)
      emit(done("engine"))
      yield* Effect.yieldNow
      expect(calls).toEqual(["save explicit", "unavailable", "resume engine"])
    }),
  )
})

test("explicit work rechecks the guard and never retries a refused send on idle", async () => {
  const { calls, emit, options, run } = fixture()
  await run(
    Effect.gen(function* () {
      const controller = yield* watchCompaction({
        ...options,
        guard: (_, stage, explicit) => Effect.succeed(explicit && stage === "save"),
      })
      emit(usage(90))
      yield* Effect.yieldNow
      expect(controller.request("ticket")).toBe(true)
      yield* Effect.yieldNow
      emit(idle)
      yield* Effect.yieldNow
      expect(calls).toEqual(["save ticket"])
      expect(controller.status.get()).toBe("idle")
    }),
  )
})
