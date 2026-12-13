import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { makeHost } from "@chatgpt-mod/runtime"
import { ChatNavigation, ConversationState, definePlugin } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Fiber, Schema } from "effect"
import { TestClock } from "effect/testing"

import { chatRoute, from, to } from "../fixtures/chat-route.ts"
import { fakeBridge } from "../harness.ts"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

type Check = Effect.Effect<void, never, ChatNavigation | ConversationState>
const check = async (run: Check, appVersion = "26.1209.22210") => {
  const probe = definePlugin({
    id: "route-test",
    inject: [ChatNavigation, ConversationState],
    config: Schema.Struct({}),
    setup: () => run,
  })
  const adapter = makeCodexAdapter({ bridge: fakeBridge().bridge, windowPanel: null })
  await act(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        const host = yield* makeHost
        expect((yield* host.load(adapter, { appVersion, settings: {} })).state).toBe("active")
        expect((yield* host.load(probe, {})).state).toBe("active")
      }).pipe(Effect.scoped),
    ),
  )
}

const open = Effect.gen(function* () {
  return yield* (yield* ChatNavigation).open({ from, to })
})

for (const version of ["26.1201.41126", "26.1209.22210"]) {
  test(version + " only confirms an empty chat once its native scope catches up", async () => {
    const route = chatRoute()
    route.install((path) => {
      route.location.pathname = path
      route.row.remove()
    })
    await check(
      Effect.gen(function* () {
        const { current } = yield* ConversationState
        expect(current.get().chatId).toBe(from)
        const pending = yield* Effect.forkChild(open)
        yield* TestClock.adjust("100 millis")
        expect(current.get().chatId).not.toBe(to)
        route.show(to)
        yield* TestClock.adjust("100 millis")
        expect((yield* Fiber.join(pending))._tag).toBe("Supported")
        expect(current.get()).toMatchObject({ chatId: to, items: [], running: false })
        expect(route.calls).toEqual(["/local/" + to])
        route.location.pathname = "/"
        document.dispatchEvent(new Event("visibilitychange"))
        expect(current.get().chatId).toBeNull()
      }).pipe(Effect.provide(TestClock.layer())),
      version,
    )
  })
}

test("the confirmed empty chat can be the source of a later explicit navigation", async () => {
  const route = chatRoute()
  route.install((path) => {
    route.location.pathname = path
    route.show(to)
    route.row.remove()
  })
  await check(
    Effect.gen(function* () {
      expect((yield* open)._tag).toBe("Supported")
      route.install((path) => {
        route.location.pathname = path
        route.show(from)
        document.body.append(route.row)
      })
      const back = yield* (yield* ChatNavigation).open({ from: to, to: from })
      expect(back._tag).toBe("Supported")
      expect((yield* ConversationState).current.get().chatId).toBe(from)
      expect(route.calls).toEqual(["/local/" + to, "/local/" + from])
    }),
  )
})

test("a chat with a client route and a verified server id can open a listed chat", async () => {
  const route = chatRoute()
  const key = "client-new-thread:019052f5-bcee-7e00-9900-223456789abc"
  route.scope.routeConversationId = key
  route.scope.clientThreadId = key
  route.location.pathname = "/local/" + key
  route.install((path) => {
    route.location.pathname = path
    route.show(to)
  })
  await check(
    Effect.gen(function* () {
      expect((yield* open)._tag).toBe("Supported")
      expect((yield* ConversationState).current.get().chatId).toBe(to)
      expect(route.calls).toEqual(["/local/" + to])
    }),
  )
})

test("the expected route and native panel cannot override a conflicting visible chat", async () => {
  const route = chatRoute()
  route.install((path) => {
    route.location.pathname = path
    route.show(to)
    route.row.dataset["appActionSidebarThreadId"] = "local:unrelated"
  })
  await check(
    Effect.gen(function* () {
      expect((yield* open)._tag).toBe("Unsupported")
      expect((yield* ConversationState).current.get().chatId).not.toBe(to)
      expect(route.calls).toEqual(["/local/" + to])
    }),
  )
})

test("a stale source, temporary destination, invalid path or missing router never navigates", async () => {
  const route = chatRoute()
  await check(
    Effect.gen(function* () {
      const navigation = yield* ChatNavigation
      expect((yield* open)._tag).toBe("Unsupported")
      route.install(() => {
        throw new Error("Unexpected navigation")
      })
      for (const id of [from, "", "../settings", to + "?hostId=other", "client-new-thread-" + to]) {
        expect((yield* navigation.open({ from, to: id }))._tag).toBe("Unsupported")
      }
      expect((yield* navigation.open({ from: "other", to }))._tag).toBe("Unsupported")
      route.location.pathname = "/settings/general-settings"
      expect((yield* open)._tag).toBe("Unsupported")
      expect(route.calls).toEqual([])
    }),
  )
})

test("unknown versions cannot use the fallback profile for navigation", async () => {
  const route = chatRoute()
  route.install(() => {
    throw new Error("Unexpected navigation")
  })
  await check(
    Effect.gen(function* () {
      expect((yield* open)._tag).toBe("Unsupported")
      expect(route.calls).toEqual([])
    }),
    "99.0.0",
  )
})

test("router rejection and redirection report failure without retries or private errors", async () => {
  const route = chatRoute()
  route.install(() => Promise.reject(new Error("private diagnostic")))
  await check(
    Effect.gen(function* () {
      const rejected = yield* open
      expect(rejected._tag).toBe("Unsupported")
      expect(JSON.stringify(rejected)).not.toContain("private diagnostic")
      route.install(() => {
        route.location.pathname = "/"
      })
      expect((yield* open)._tag).toBe("Unsupported")
      expect(route.calls).toEqual(["/local/" + to, "/local/" + to])
      expect((yield* ConversationState).current.get().chatId).toBe(from)
    }),
  )
})

test("a resolved route with the old panel times out without reporting success", async () => {
  const route = chatRoute()
  route.install((path) => {
    route.location.pathname = path
  })
  await check(
    Effect.gen(function* () {
      const pending = yield* Effect.forkChild(open)
      yield* TestClock.adjust("6 seconds")
      expect((yield* Fiber.join(pending))._tag).toBe("Unsupported")
      expect(route.calls).toEqual(["/local/" + to])
      expect((yield* ConversationState).current.get().chatId).toBe(from)
    }).pipe(Effect.provide(TestClock.layer())),
  )
})
