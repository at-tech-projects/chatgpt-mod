import { expect, test } from "bun:test"

import { definePlugin, provide } from "@chatgpt-mod/sdk"
import { Context, Effect, Schema } from "effect"

import { createHostApi, type HostCore, installHost } from "../src/renderer/host-api.ts"
import { sharedModules } from "../src/renderer/modules.ts"

class Clock extends Context.Service<Clock, { readonly version: string }>()("test/Clock") {}

const events: Array<string> = []
const located: Array<string> = []

const fakeCore: HostCore = {
  plugins: ({ appVersion }) => [
    {
      plugin: definePlugin({
        id: "fake-core",
        config: Schema.Struct({ appVersion: Schema.String }),
        setup: (config) => provide(Clock, { version: config.appVersion }),
      }),
      config: { appVersion },
    },
  ],
  diagnose: (appVersion) => ({ appVersion }),
  probe: (name) => Promise.resolve({ probe: name }),
  locate: (target) => {
    located.push(target)
    return []
  },
}

const counter = (version: string) =>
  definePlugin({
    id: "counter",
    inject: [Clock],
    config: Schema.Struct({ step: Schema.Int }),
    setup: (config) =>
      Effect.gen(function* () {
        const clock = yield* Clock
        yield* Effect.acquireRelease(
          Effect.sync(() => events.push(`${version} step=${config.step} on ${clock.version}`)),
          () => Effect.sync(() => events.push(`${version} disposed`)),
        )
      }),
  })

const boot = { protocol: 1, appVersion: "26.1201.41126", configs: { counter: { step: 3 } } }

test("user plugins start once the core plugins publish their services", async () => {
  events.length = 0
  const api = createHostApi(sharedModules, fakeCore)
  const pending = await api.register(counter("v1"))
  expect(pending).toMatchObject({ state: "pending", missing: ["test/Clock"] })
  api.configure(boot)
  await api.register(counter("v2"))
  expect(api.status().map((status) => [status.id, status.state])).toEqual([
    ["counter", "active"],
    ["fake-core", "active"],
  ])
  expect(api.diagnostics()).toEqual({ appVersion: "26.1201.41126" })
  expect(await api.unregister("counter")).toBe(true)
  expect(events).toEqual(["v2 step=3 on 26.1201.41126", "v2 disposed"])
})

test("an invalid boot payload is ignored and logged", () => {
  const api = createHostApi(sharedModules, fakeCore)
  api.configure({ protocol: "one" })
  expect(api.status()).toEqual([])
})

test("the host resolves surface targets through the core, before and after boot", () => {
  located.length = 0
  const api = createHostApi(sharedModules, fakeCore)
  expect(api.locate("anchor:new-chat.setup")).toEqual([])
  api.configure(boot)
  expect(api.locate("panel:notes/editor")).toEqual([])
  expect(located).toEqual(["anchor:new-chat.setup", "panel:notes/editor"])
})

test("installing the host again disposes the previous one", async () => {
  events.length = 0
  const first = installHost(sharedModules, fakeCore)
  first.configure(boot)
  await first.register(counter("old"))
  const second = installHost(sharedModules, fakeCore)
  await Effect.runPromise(Effect.yieldNow)
  expect(events).toEqual(["old step=3 on 26.1201.41126", "old disposed"])
  expect(Reflect.get(globalThis, "__chatgptMod")).toBe(second)
  expect(second.modules.effect).toBe(sharedModules.effect)
})
