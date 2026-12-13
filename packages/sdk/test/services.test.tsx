import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  callAppServer,
  AppServer,
  Composer,
  ChatNavigation,
  Conversation,
  ConversationState,
  definePanel,
  definePlugin,
  defineEvent,
  emit,
  Events,
  on,
  Panels,
  registerPanel,
  transformPrompt,
  useActiveChat,
  useEvent,
  usePanel,
  mount,
  Anchors,
  Slots,
} from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Schema } from "effect"
import { useState } from "react"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const Ping = defineEvent<number>("test.ping")

test("plugins exchange typed events; handlers stop with their plugin", async () => {
  const received: Array<number> = []
  const listener = definePlugin({
    id: "listener",
    inject: [Events],
    config: Schema.Struct({}),
    setup: () =>
      on(Ping, (n) =>
        n < 0
          ? Effect.die("negative")
          : Effect.sync(() => {
              received.push(n)
            }),
      ),
  })
  const sender = definePlugin({
    id: "sender",
    inject: [Events],
    config: Schema.Struct({}),
    setup: () => Effect.all([emit(Ping, 1), emit(Ping, -1), emit(Ping, 2)]),
  })
  const core = testCore()
  const { statuses, close } = await core.start(listener, sender)
  expect(statuses.map((status) => status.state)).toEqual(["active", "active"])
  await act(async () => {
    await Effect.runPromise(Effect.sleep("10 millis"))
  })
  expect(received).toEqual([1, 2])
  await close()
  core.emit(Ping, 3)
  expect(received).toEqual([1, 2])
})

const LastTurn = () => {
  const [status, setStatus] = useState("none")
  const chatId = useActiveChat()
  useEvent(
    Conversation.TurnCompleted,
    (turn) => {
      setStatus(`${turn.chatId} ${turn.status}`)
    },
    { scope: "active" },
  )
  return <output>{`${chatId ?? "home"}: ${status}`}</output>
}

test("components follow the chat on screen and its user turns only", async () => {
  const plugin = definePlugin({
    id: "last-turn",
    inject: [Slots, Events, ConversationState],
    config: Schema.Struct({}),
    setup: () => mount(Anchors.Window.TitleBar, LastTurn),
  })
  const core = testCore()
  const { close } = await core.start(plugin)
  core.showChat("c1")
  const turn = {
    chatId: "c1",
    turnId: "t1",
    status: "failed",
    error: "boom",
    durationMs: 3,
    origin: "user",
    active: true,
  } as const
  core.emit(Conversation.TurnCompleted, turn)
  expect(core.anchor("window.title-bar")?.textContent).toBe("c1: c1 failed")
  core.emit(Conversation.TurnCompleted, { ...turn, chatId: "title", origin: "auxiliary" })
  core.emit(Conversation.TurnCompleted, { ...turn, chatId: "c2", active: false })
  expect(core.anchor("window.title-bar")?.textContent).toBe("c1: c1 failed")
  await close()
})

test("prompt transforms and typed app-server requests can be tested without Codex", async () => {
  const titles: Array<string> = []
  const plugin = definePlugin({
    id: "prompts",
    inject: [Composer, AppServer],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        yield* transformPrompt(({ text, chatId }) => `${text} (${chatId ?? "new"})`)
        const page = yield* callAppServer("thread/list", { limit: 1 })
        titles.push(...page.data.map((thread) => thread.name ?? thread.preview))
      }),
  })
  const thread = {
    id: "t",
    name: null,
    preview: "Hello",
    cwd: "/",
    updatedAt: 1,
    model: null,
    reasoningEffort: null,
    status: { type: "idle" },
  }
  const core = testCore({
    appServer: { "thread/list": () => ({ data: [thread], nextCursor: null }) },
  })
  const { statuses, close } = await core.start(plugin)
  expect(statuses[0]?.state).toBe("active")
  expect(titles).toEqual(["Hello"])
  expect(await core.composer.submit("hi", "c1")).toBe("hi (c1)")
  await close()
  expect(await core.composer.submit("hi")).toBe("hi")
})

const Notes = definePanel({ id: "notes", title: "Notes", component: () => <p>notes</p> })
const Opener = () => {
  const panel = usePanel(Notes)
  return (
    <button type="button" onClick={() => void (panel.isOpen ? panel.close() : panel.open())}>
      {panel.isOpen ? "close" : "open"}
    </button>
  )
}

test("a registered panel opens and closes from a component", async () => {
  const plugin = definePlugin({
    id: "notes-plugin",
    inject: [Slots, Panels],
    config: Schema.Struct({}),
    setup: () => Effect.all([registerPanel(Notes), mount(Anchors.Window.TitleBar, Opener)]),
  })
  const core = testCore()
  const { close } = await core.start(plugin)
  const button = core.anchor("window.title-bar")?.querySelector("button")
  await act(async () => {
    button?.click()
    await Effect.runPromise(Effect.sleep("1 millis"))
  })
  expect(core.panel("notes-plugin/notes")?.textContent).toBe("notes")
  expect(button?.textContent).toBe("close")
  await act(async () => {
    button?.click()
    await Effect.runPromise(Effect.sleep("1 millis"))
  })
  expect(core.panel("notes-plugin/notes")).toBeNull()
  await close()
})

test("ChatNavigation.open switches chats, emits the change and refuses a stale source", async () => {
  const core = testCore()
  const changes: Array<unknown> = []
  const plugin = definePlugin({
    id: "navigator",
    inject: [Events, ChatNavigation, ConversationState],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const navigation = yield* ChatNavigation
        const state = yield* ConversationState
        yield* on(Conversation.ActiveChanged, (change) =>
          Effect.sync(() => {
            changes.push({ change, current: state.current.get().chatId })
          }),
        )
        expect(state.current.get().chatId).toBeNull()
        expect(yield* navigation.open({ from: null, to: "b" })).toEqual({ _tag: "Supported" })
        const opened = core.conversation.get()
        const snapshot = structuredClone(opened)
        expect((yield* navigation.open({ from: null, to: "c" }))._tag).toBe("Unsupported")
        expect(core.conversation.get()).toBe(opened)
        expect(core.conversation.get()).toEqual(snapshot)
      }),
  })
  const { statuses, close } = await core.start(plugin)
  await close()
  expect(statuses[0]?.state).toBe("active")
  expect(changes).toEqual([{ change: { chatId: "b", previous: null }, current: "b" }])
})
