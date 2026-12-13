import { expect, test } from "bun:test"

import { definePlugin, makeHost, provide } from "@chatgpt-mod/runtime"
import { Context, Effect, Schema } from "effect"
import type { Scope } from "effect"

import { runScoped } from "./run.ts"

class Greeter extends Context.Service<Greeter, { readonly greet: (name: string) => string }>()(
  "test/Greeter",
) {}

const NoConfig = Schema.Struct({})

class Boom extends Schema.TaggedError<Boom, { readonly brand: unique symbol }>()("Boom", {
  message: Schema.String,
}) {}

const recorder = () => {
  const events: Array<string> = []
  const track = (name: string) =>
    Effect.acquireRelease(
      Effect.sync(() => events.push(`start ${name}`)),
      () => Effect.sync(() => events.push(`stop ${name}`)),
    )
  return { events, track }
}

const greeterPlugin = (track: (name: string) => Effect.Effect<unknown, never, Scope.Scope>) =>
  definePlugin({
    id: "greeter",
    config: Schema.Struct({ punctuation: Schema.String }),
    setup: (config) =>
      Effect.gen(function* () {
        yield* track("greeter")
        yield* provide(Greeter, { greet: (name) => `Hello ${name}${config.punctuation}` })
      }),
  })

test("unloading a plugin releases everything it acquired", async () => {
  const { events, track } = recorder()
  const plugin = definePlugin({
    id: "simple",
    config: NoConfig,
    setup: () => Effect.all([track("a"), track("b")]),
  })
  await runScoped(
    Effect.gen(function* () {
      const host = yield* makeHost
      expect((yield* host.load(plugin, {})).state).toBe("active")
      expect(yield* host.unload("simple")).toBe(true)
      expect(yield* host.status).toEqual([])
    }),
  )
  expect(events).toEqual(["start a", "start b", "stop b", "stop a"])
})

test("a plugin waits for injected services and stops when they disappear", async () => {
  const { events, track } = recorder()
  const greetings: Array<string> = []
  const consumer = definePlugin({
    id: "consumer",
    inject: [Greeter],
    config: NoConfig,
    setup: () =>
      Effect.gen(function* () {
        const greeter = yield* Greeter
        greetings.push(greeter.greet("Ada"))
        yield* track("consumer")
      }),
  })
  await runScoped(
    Effect.gen(function* () {
      const host = yield* makeHost
      const pending = yield* host.load(consumer, {})
      expect(pending).toMatchObject({ state: "pending", missing: ["test/Greeter"] })
      yield* host.load(greeterPlugin(track), { punctuation: "!" })
      expect((yield* host.status).map((status) => status.state)).toEqual(["active", "active"])
      yield* host.unload("greeter")
      expect((yield* host.status)[0]).toMatchObject({ id: "consumer", state: "pending" })
      yield* host.load(greeterPlugin(track), { punctuation: "?" })
      expect((yield* host.status).map((status) => status.state)).toEqual(["active", "active"])
    }),
  )
  expect(greetings).toEqual(["Hello Ada!", "Hello Ada?"])
  expect(events.slice(0, 6)).toEqual([
    "start greeter",
    "start consumer",
    "stop consumer",
    "stop greeter",
    "start greeter",
    "start consumer",
  ])
})

test("reloading a plugin disposes the previous instance before starting the new one", async () => {
  const { events, track } = recorder()
  const version = (n: number) =>
    definePlugin({ id: "reloadable", config: NoConfig, setup: () => track(`v${n}`) })
  await runScoped(
    Effect.gen(function* () {
      const host = yield* makeHost
      yield* host.load(version(1), {})
      yield* host.load(version(2), {})
    }),
  )
  expect(events).toEqual(["start v1", "stop v1", "start v2", "stop v2"])
})

test("invalid configuration fails only that plugin", async () => {
  const { track } = recorder()
  await runScoped(
    Effect.gen(function* () {
      const host = yield* makeHost
      const failed = yield* host.load(greeterPlugin(track), { punctuation: 42 })
      expect(failed.state).toBe("failed")
      expect(failed.error).toContain("punctuation")
      const other = definePlugin({ id: "other", config: NoConfig, setup: () => Effect.void })
      expect((yield* host.load(other, {})).state).toBe("active")
    }),
  )
})

test("a failing setup releases what it acquired before failing", async () => {
  const { events, track } = recorder()
  const broken = definePlugin({
    id: "broken",
    config: NoConfig,
    setup: () => track("partial").pipe(Effect.andThen(Effect.fail(new Boom({ message: "boom" })))),
  })
  await runScoped(
    Effect.gen(function* () {
      const host = yield* makeHost
      const status = yield* host.load(broken, {})
      expect(status).toMatchObject({ state: "failed", error: "boom" })
    }),
  )
  expect(events).toEqual(["start partial", "stop partial"])
})

test("a second provider of the same service fails to start", async () => {
  const { track } = recorder()
  const impostor = definePlugin({
    id: "impostor",
    config: NoConfig,
    setup: () => provide(Greeter, { greet: () => "nope" }),
  })
  await runScoped(
    Effect.gen(function* () {
      const host = yield* makeHost
      yield* host.load(greeterPlugin(track), { punctuation: "." })
      const status = yield* host.load(impostor, {})
      expect(status.state).toBe("failed")
      expect(status.error).toContain("test/Greeter")
    }),
  )
})

test("closing the host scope disposes every plugin", async () => {
  const { events, track } = recorder()
  const plugin = (id: string) => definePlugin({ id, config: NoConfig, setup: () => track(id) })
  await runScoped(
    Effect.gen(function* () {
      const host = yield* makeHost
      yield* host.load(plugin("one"), {})
      yield* host.load(plugin("two"), {})
    }),
  )
  expect(events).toEqual(["start one", "start two", "stop two", "stop one"])
})
