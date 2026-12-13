import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"

import { makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { makeHost } from "@chatgpt-mod/runtime"
import { type ConversationSnapshot, writable } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Function } from "effect"

import { collectWitness, runStrictConformance } from "../../src/conformance/strict.ts"
import { selectProfile } from "../../src/profiles.ts"
import { makeSessionSurfaces } from "../../src/sessions/surfaces.tsx"
import { makeUiServices } from "../../src/ui-services.ts"

const appVersion = "26.1201.41126"
const { profile } = selectProfile(appVersion)
let page = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  page = await Bun.file(new URL("../fixtures/26-1201/codex.html", import.meta.url)).text()
})
beforeEach(() => {
  document.body.innerHTML = page
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await new Promise<void>((resolve) => {
    setImmediate(resolve)
  })
  await GlobalRegistrator.unregister()
})

const registered = (core: unknown, version = appVersion, windowPanel: string | null = null) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const probes = new Map<string, () => Promise<unknown>>()
      const host = yield* makeHost
      const adapter = makeCodexAdapter({
        bridge: undefined,
        windowPanel,
        probe: (name, action) => {
          probes.set(name, action)
        },
      })
      const status = yield* host.load(adapter, { appVersion: version, settings: {}, core })
      expect(status.state).toBe("active")
      expect(document.querySelector("[data-chatgpt-mod-header-witness]")).toBeNull()
      return [...probes.keys()].toSorted()
    }).pipe(Effect.scoped),
  )

test("only an opted-in main window on an exact build offers the strict probes", async () => {
  const normal = ["conformance", "fidelity"]
  expect(await registered({})).toEqual(normal)
  expect(await registered({ qualification: "true" })).toEqual(normal)
  expect(await registered({ qualification: true }, "99.0.0")).toEqual(normal)
  expect(await registered({ qualification: true }, appVersion, "test/tool")).toEqual(normal)
  expect(await registered({ qualification: true })).toEqual([
    "conformance",
    "conformance-strict",
    "fidelity",
    "routing.start",
  ])
})

const services = Effect.gen(function* () {
  const current = writable<ConversationSnapshot>({
    chatId: "chat-1",
    running: false,
    lastTurn: null,
    items: [],
  })
  const { watcher, slots } = yield* makeUiServices(document, profile, undefined, null)
  const surfaces = yield* makeSessionSurfaces(document, profile, watcher, current, true)
  return { slots, surfaces }
})

const campaign = {
  activeChat: () => "chat-1",
  takeTurns: () => Effect.sync(Function.constUndefined),
  chatId: undefined,
  messageId: undefined,
}

test("strict conformance consumes A once and restores the page before navigating", async () => {
  const steps: string[] = []
  const before = document.querySelector("#root")?.innerHTML
  const turns = [{ chat: "A", turn: 1, active: true, origin: "user" }] as const
  const takeTurns = () => {
    steps.push("turns")
    return Effect.succeed(turns)
  }
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const live = yield* services
      return yield* runStrictConformance(
        {
          doc: document,
          appVersion,
          profile,
          exact: true,
          bridge: false,
          theme: { profile: profile.name, source: profile.source, missing: [] },
          observed: { rpc: new Map([[profile.rpc.request, 1]]), window: 0, threads: 0 },
          approvals: () => 0,
          request: Effect.succeed(null),
          codex: { _tag: "Unavailable", reason: "fixture" },
          codexReport: {
            buttonPill: null,
            glyphs: 0,
            wanted: 0,
            missingGlyphs: [],
            nativeButton: "off",
          },
          scenes: {
            ready: Effect.sync(() => {
              steps.push("ready")
            }),
            home: Effect.sync(() => {
              if (!steps.includes("home"))
                expect(document.querySelector("#root")?.innerHTML).toBe(before)
              steps.push("home")
              document.body.replaceChildren()
              return true
            }),
            settings: Effect.sync(() => {
              steps.push("settings")
              return false
            }),
          },
          tabs: () => ({
            controller: false,
            registry: false,
            scope: false,
            navigation: false,
            reason: null,
          }),
          native: Effect.succeed([]),
        },
        { ...campaign, takeTurns },
        live,
      )
    }).pipe(Effect.scoped),
  )
  expect(steps).toEqual(["ready", "turns", "home", "settings", "home"])
  expect(result.witness).toMatchObject({
    source: "observed",
    testChat: "A",
    turns,
    header: { actions: [0, 1, 2, 2], nativeRestored: true },
    message: { id: "M", chat: "A", actions: [0, 1] },
    agent: { chat: "A", views: [0, 1, 0] },
  })
  expect(result.checks.find(({ id }) => id === "behavior.chat.routing")?.status).toBe("skipped")
  expect(JSON.stringify(result.witness)).not.toContain("chat-1")
})

test("the foreground alone never identifies A, a conflicting target aborts before any slot", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const live = yield* services
      const ctx = { doc: document, profile }
      const witness = yield* collectWitness(ctx, campaign, live)
      expect(Object.keys(witness).toSorted()).toEqual(["header", "source"])
      const conflict = yield* Effect.flip(
        collectWitness(
          ctx,
          { ...campaign, chatId: "chat-2" },
          {
            ...live,
            slots: { mount: () => Effect.die("unexpected mount") },
          },
        ),
      )
      expect(conflict._tag).toBe("TargetMismatch")
    }).pipe(Effect.scoped),
  )
})

test("a bound chat needs no routing trace, and a change during collection stops the probe", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const live = yield* services
      const ctx = { doc: document, profile }
      const bound = { ...campaign, chatId: "chat-1", messageId: "msg-1" }
      const witness = yield* collectWitness(ctx, bound, live)
      expect(witness.testChat).toBe("A")
      expect(witness.message?.id).toBe("M")
      expect(witness).not.toHaveProperty("turns")
      let active = bound.chatId
      const before = document.body.innerHTML
      const seen: string[] = []
      const result = yield* Effect.flip(
        collectWitness(
          ctx,
          { ...bound, activeChat: () => active },
          {
            ...live,
            slots: {
              mount: (anchor, component, owner) => {
                seen.push(anchor)
                active = "chat-2"
                return live.slots.mount(anchor, component, owner)
              },
            },
          },
        ),
      )
      expect(result._tag).toBe("TargetMismatch")
      expect(seen).toEqual(["message.actions"])
      expect(document.body.innerHTML).toBe(before)
    }).pipe(Effect.scoped),
  )
})
