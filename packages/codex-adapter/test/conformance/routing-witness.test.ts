import { expect, test } from "bun:test"

import {
  type AppServer,
  Conversation,
  type ConversationSnapshot,
  makeEventBus,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { installRoutingWitness } from "../../src/conformance/routing-witness.ts"
import { child, thread } from "../sessions/threads.ts"

test("isolated routing observation binds the two roots and their child once, without starting turns", async () => {
  const events = makeEventBus()
  const current = writable<ConversationSnapshot>({
    chatId: "A",
    lastTurn: null,
    items: [],
    running: false,
  })
  const probes = new Map<string, () => Promise<unknown>>()
  const start = () =>
    Effect.promise(() => probes.get("routing.start")?.() ?? Promise.resolve(false))
  const roots = [thread, { ...thread, id: "another" }]
  const server: AppServer["Service"] = {
    request: (method, query) => {
      if (
        method === "thread/turns/list" &&
        query !== null &&
        typeof query === "object" &&
        "threadId" in query
      ) {
        const ids =
          query.threadId === thread.id
            ? ["second", "first"]
            : query.threadId === child.id
              ? ["fourth"]
              : ["third"]
        return Effect.succeed({
          backwardsCursor: null,
          nextCursor: null,
          data: ids.map((id) => ({
            id,
            rootTurnId: null,
            items: [],
            itemsView: "full",
            startedAt: 1,
            completedAt: 2,
            durationMs: 1,
            status: "completed",
            error: null,
          })),
        })
      }
      expect(method).toBe("thread/list")
      const isChild = query !== null && typeof query === "object" && "parentThreadId" in query
      return Effect.succeed({
        data: isChild ? [child] : roots,
        backwardsCursor: null,
        nextCursor: null,
      })
    },
    notifications: () => Effect.die("unexpected subscription"),
    interceptRequests: () => Effect.die("unexpected interception"),
  }
  const fire = (chatId: string, turnId: string, active: boolean) =>
    events.emit(Conversation.TurnStarted, {
      status: "running",
      chatId,
      turnId,
      active,
      origin: chatId === child.id ? "auxiliary" : "user",
      durationMs: null,
      error: null,
    })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const take = yield* installRoutingWitness(
          {
            bridge: undefined,
            windowPanel: null,
            probe: (name, action) => {
              probes.set(name, action)
            },
          },
          events,
          { current },
          server,
        )
        yield* fire(thread.id, "ignored", true)
        expect(yield* take()).toBeUndefined()
        expect(yield* start()).toBe(true)
        yield* fire(thread.id, "first", true)
        current.set({ ...current.get(), chatId: "another" })
        yield* fire(thread.id, "second", false)
        yield* fire("another", "third", true)
        yield* fire(child.id, "fourth", false)
        current.set({ ...current.get(), chatId: thread.id })
        expect(yield* take()).toEqual([
          { chat: "A", turn: 1, active: true, origin: "user" },
          { chat: "A", turn: 2, active: false, origin: "user" },
          { chat: "B", turn: 3, active: true, origin: "user" },
          { chat: "child", turn: 4, active: false, origin: "auxiliary" },
        ])
        expect(yield* take()).toBeUndefined()
        expect(yield* start()).toBe(true)
        yield* fire(thread.id, "second", true)
        yield* fire(thread.id, "second", false)
        const outOfOrder = yield* take()
        expect(outOfOrder?.[0]).toMatchObject({ chat: "A", turn: 2 })
        expect(outOfOrder?.[1]).toMatchObject({ chat: "other", turn: 2 })
        roots.pop()
        expect(yield* start()).toBe(false)
        expect(yield* take()).toBeUndefined()
      }),
    ),
  )
})
