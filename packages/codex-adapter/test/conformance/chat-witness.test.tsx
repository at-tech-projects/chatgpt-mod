import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"

import { type ConversationSnapshot, writable } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { type Witness, witnessChecks } from "../../src/conformance/behavior.ts"
import { observeChatWitness } from "../../src/conformance/chat-witness.tsx"
import { watchDom } from "../../src/page/dom.ts"
import { makeSlots } from "../../src/page/slots.ts"
import { type BuildProfile, selectProfile } from "../../src/profiles.ts"
import { makeSessionSurfaces } from "../../src/sessions/surfaces.tsx"

const fixture = (name: string) => Bun.file(new URL(`../fixtures/${name}`, import.meta.url)).text()
const { profile } = selectProfile("26.1201.41126")
let html = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  html = await fixture("codex-26.1201.html")
})
beforeEach(() => {
  document.body.innerHTML = html
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  // React schedules passive cleanup after unmount.
  await new Promise<void>((resolve) => {
    setImmediate(resolve)
  })
  await GlobalRegistrator.unregister()
})

const element = (selector: string) => {
  const node = document.querySelector<HTMLElement>(selector)
  if (!node) throw new Error(`Missing fixture element ${selector}`)
  return node
}

const services = (candidate: BuildProfile = profile) =>
  Effect.gen(function* () {
    const chatId = "chat-1"
    const current = writable<ConversationSnapshot>({
      chatId,
      running: false,
      lastTurn: null,
      items: [],
    })
    const watcher = yield* watchDom(document, candidate.watchedAttributes)
    const slots = yield* makeSlots(document, candidate, watcher)
    const surfaces = yield* makeSessionSurfaces(document, candidate, watcher, current, true)
    return { doc: document, profile: candidate, chatId, slots, surfaces }
  })

const run = (candidate = profile) =>
  Effect.runPromise(Effect.scoped(Effect.flatMap(services(candidate), observeChatWitness)))

const verdicts = (witness: Witness) => {
  const checks = witnessChecks(witness, profile)
  return ["anchor.message.actions", "behavior.session.agent"].map(
    (id) => checks.find((check) => check.id === id)?.status,
  )
}

test("clicks only the action in the initial assistant message and restores the original editor", async () => {
  const editor = element(profile.composer.editor)
  const clicks: (string | undefined)[] = []
  element("main").addEventListener(
    "click",
    (event) => {
      if (event.target instanceof Element)
        clicks.push(
          event.target.closest<HTMLElement>("[data-response-update-item]")?.dataset[
            "responseUpdateItem"
          ],
        )
    },
    true,
  )
  const witness = await run()
  expect(witness).toEqual({
    source: "observed",
    testChat: "A",
    message: { chat: "A", id: "M", hosts: 1, actions: [0, 1], remaining: 0 },
    agent: { chat: "A", views: [0, 1, 0], nativeVisible: [true, false, true] },
  })
  expect(verdicts(witness)).toEqual(["ok", "ok"])
  expect(clicks).toEqual(["msg-1"])
  expect(element(profile.composer.editor)).toBe(editor)
  expect(editor.textContent).toBe("Bonjour")
  expect(
    document.querySelector("[inert], [data-chatgpt-mod-anchor], [data-chatgpt-mod-surface]"),
  ).toBeNull()
})

test("never infers A from the foreground or falls back to another M", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* services()
        const other = yield* observeChatWitness({ ...target, chatId: "chat-2" })
        expect(other).toEqual({ source: "observed" })
        const missing = yield* observeChatWitness({ ...target, messageId: "absent" })
        expect(verdicts(missing)).toEqual(["skipped", "ok"])
        element(profile.composer.editor).remove()
        expect(verdicts(yield* observeChatWitness(target))).toEqual(["ok", "skipped"])
      }),
    ),
  )
})

test("the 26.1209 scene without a message ID can still prove the surface", async () => {
  document.body.innerHTML = await fixture("codex-26.1209.22210.html")
  const row = element("[data-sidebar-archive-thread-id]")
  row.dataset["appActionSidebarThreadId"] = "local:chat-1"
  row.dataset["sidebarArchiveThreadId"] = "chat-1"
  const response = element("[data-response-update-thread]")
  response.dataset["responseUpdateThread"] = "chat-1"
  response.dataset["responseAnnotationConversation"] = "chat-1"
  response.dataset["responseUpdateTurn"] = "turn"
  expect(verdicts(await run(selectProfile("26.1209.22210").profile))).toEqual(["skipped", "ok"])
})

test("a real button under the wrong message cannot prove M even with the right props", async () => {
  const resolve = profile.anchors["message.actions"]
  if (!resolve) throw new Error("Missing message anchor")
  const witness = await run({
    ...profile,
    anchors: {
      ...profile.anchors,
      "message.actions": (doc) =>
        resolve(doc).map(({ key, props, before }) => ({
          key,
          props,
          before,
          parent: element("#user-actions"),
        })),
    },
  })
  expect(witness.message?.hosts).toBe(0)
  expect(witness.message?.actions).toEqual([0, 0])
  expect(verdicts(witness)).toEqual(["broken", "ok"])
})

test("a recycled row cannot become M during slot resolution", async () => {
  const resolve = profile.anchors["message.actions"]
  if (!resolve) throw new Error("Missing message anchor")
  const targets = resolve(document)
  const witness = await run({
    ...profile,
    anchors: {
      ...profile.anchors,
      "message.actions": () => {
        element("[data-response-update-item]").dataset["responseUpdateItem"] = "recycled"
        return targets
      },
    },
  })
  expect(witness.message?.id).toBe("other")
  expect(witness.message?.actions).toEqual([0, 0])
  expect(verdicts(witness)).toEqual(["broken", "ok"])
})

test("a click intercepted before the React handler is contradictory", async () => {
  element("#assistant-actions").addEventListener(
    "click",
    (event) => {
      event.stopPropagation()
    },
    true,
  )
  const witness = await run()
  expect(witness.message?.hosts).toBe(1)
  expect(witness.message?.actions).toEqual([0, 0])
  expect(verdicts(witness)).toEqual(["broken", "ok"])
})

test("a successful click cannot conceal an extra host left behind", async () => {
  const actions = element("#assistant-actions")
  actions.addEventListener(
    "click",
    () => {
      const host = element("#assistant-actions [data-chatgpt-mod-anchor]")
      actions.append(host.cloneNode(false))
    },
    true,
  )
  const witness = await run()
  expect(witness.message?.actions).toEqual([0, 1])
  expect(witness.message?.remaining).toBe(1)
  expect(verdicts(witness)).toEqual(["broken", "ok"])
})

test("the view and mask attributes alone cannot prove the editor was hidden", async () => {
  const witness = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* services()
        const mask = [...document.querySelectorAll("style[data-chatgpt-mod]")].find((style) =>
          style.textContent.includes("[data-chatgpt-mod-native-surface]"),
        )
        if (!mask) throw new Error("Missing native surface mask")
        mask.remove()
        return yield* observeChatWitness(target)
      }),
    ),
  )
  expect(witness.agent?.views).toEqual([0, 1, 0])
  expect(witness.agent?.nativeVisible).toEqual([true, true, true])
  expect(verdicts(witness)).toEqual(["ok", "broken"])
})

test("a view rendered for another chat contradicts an otherwise correct replacement", async () => {
  const witness = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* services()
        return yield* observeChatWitness({
          ...target,
          surfaces: {
            ...target.surfaces,
            register: (name, plugin, View) =>
              target.surfaces.register(name, plugin, () => <View chatId="chat-2" />),
          },
        })
      }),
    ),
  )
  expect(witness.agent).toEqual({
    chat: "other",
    views: [0, 1, 0],
    nativeVisible: [true, false, true],
  })
  expect(verdicts(witness)).toEqual(["ok", "broken"])
})

test("a failed disable is observed before scope cleanup restores the editor", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* services()
        const { surfaces } = target
        const witness = yield* observeChatWitness({
          ...target,
          surfaces: {
            ...surfaces,
            setEnabled: (name, plugin, chatId, enabled) =>
              enabled
                ? surfaces.setEnabled(name, plugin, chatId, true)
                : Effect.succeed({ _tag: "Supported" }),
          },
        })
        expect(witness.agent?.views).toEqual([0, 1, 1])
        expect(witness.agent?.nativeVisible).toEqual([true, false, false])
        expect(verdicts(witness)).toEqual(["ok", "broken"])
        expect(surfaces.current.get().owner).toBeNull()
        expect(document.querySelector("[inert], [data-chatgpt-mod-surface]")).toBeNull()
      }),
    ),
  )
})

test("interruption during replacement releases the claim and restores the composer", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* services()
        const { surfaces } = target
        const states: string[] = []
        const exit = yield* Effect.exit(
          observeChatWitness({
            ...target,
            surfaces: {
              ...surfaces,
              setEnabled: (...args) =>
                surfaces.setEnabled(...args).pipe(
                  Effect.tap(() => {
                    states.push(surfaces.current.get().status)
                    return Effect.interrupt
                  }),
                ),
            },
          }),
        )
        expect(states).toEqual(["replaced"])
        expect(exit._tag).toBe("Failure")
        expect(surfaces.current.get().owner).toBeNull()
        expect(document.querySelector("[inert], [data-chatgpt-mod-surface]")).toBeNull()
        expect(verdicts(yield* observeChatWitness(target))).toEqual(["ok", "ok"])
      }),
    ),
  )
})

test("an active plugin keeps its surface and message hosts untouched", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* services()
        const { slots, surfaces, chatId } = target
        const plugin = { id: "existing", name: "Existing", publish: () => Effect.void }
        yield* slots.mount("message.actions", () => <b>Existing</b>, plugin)
        const actions = element("#assistant-actions [data-chatgpt-mod-anchor]")
        expect(verdicts(yield* observeChatWitness(target))).toEqual(["skipped", "ok"])
        yield* surfaces.register("agent", plugin, () => <div>Existing</div>)
        yield* surfaces.setEnabled("agent", plugin, chatId, true)
        const host = element("[data-chatgpt-mod-surface]")
        const witness = yield* observeChatWitness(target)
        expect(verdicts(witness)).toEqual(["skipped", "skipped"])
        expect(surfaces.current.get().owner).toBe(plugin.id)
        expect(host.isConnected).toBe(true)
        expect(actions.isConnected).toBe(true)
      }),
    ),
  )
})
