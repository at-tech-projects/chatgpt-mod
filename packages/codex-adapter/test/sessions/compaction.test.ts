import { expect, test } from "bun:test"

import type { SessionEvent } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeSessions } from "../../src/sessions/host.ts"

const fixture = () => {
  const listeners = new Map<string, (params: unknown) => void>()
  const sessions = makeSessions({
    request: () => Effect.die("unexpected request"),
    interceptRequests: () => Effect.die("unexpected interception"),
    notifications: (method, notify) =>
      Effect.acquireRelease(
        Effect.sync(() => listeners.set(method, notify)),
        () => Effect.sync(() => listeners.delete(method)),
      ).pipe(Effect.asVoid),
  })
  const seen: SessionEvent[] = []
  const listen = sessions.onEvent((event) => {
    seen.push(event)
  })
  const emit = (method: string, value: unknown) => listeners.get(method)?.(value)
  return { listen, emit, seen, listeners }
}

const ref = { threadId: "A", turnId: "one" }
const item = { type: "contextCompaction", id: "native" }

test("modern and legacy completions identify one compaction per thread and turn in either order", () => {
  const { listen, emit, seen, listeners } = fixture()
  const other = { ...ref, threadId: "B" }
  const next = { ...ref, turnId: "two" }
  const observe = Effect.scoped(
    Effect.gen(function* () {
      yield* listen
      emit("item/completed", { ...ref, item })
      emit("thread/compacted", other)
      emit("item/completed", { ...other, item })
      emit("thread/compacted", next)
      emit("item/completed", { ...ref, item: { ...item, id: "duplicate" } })
      emit("thread/compacted", ref)
    }),
  )
  Effect.runSync(observe)
  expect(listeners.size).toBe(0)
  emit("thread/compacted", { ...ref, turnId: "late" })
  const expected: SessionEvent[] = [
    { kind: "compacted", ...ref },
    { kind: "compacted", ...other },
    { kind: "compacted", ...next },
  ]
  expect(seen).toEqual(expected)
  Effect.runSync(observe)
  expect(seen).toEqual([...expected, ...expected])
})

test("starts, ordinary items and invalid notifications do not confirm compaction", () => {
  const { listen, emit, seen } = fixture()
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* listen
        emit("item/started", { ...ref, item })
        emit("item/completed", { ...ref, item: { ...item, id: "" } })
        emit("item/completed", { ...ref, turnId: " ", item })
        emit("thread/compacted", { ...ref, threadId: null })
        emit("item/completed", { ...ref, item: { type: "agentMessage", id: "m", text: "ok" } })
        emit("item/completed", { ...ref, item })
      }),
    ),
  )
  expect(seen).toEqual([
    { kind: "item-started", ...ref, item: { kind: "other", ...item } },
    { kind: "item-completed", ...ref, item: { kind: "agent-message", id: "m", text: "ok" } },
    { kind: "compacted", ...ref },
  ])
})
