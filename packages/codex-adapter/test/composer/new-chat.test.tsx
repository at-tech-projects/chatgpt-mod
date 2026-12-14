import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { makeHost, type Plugin } from "@chatgpt-mod/runtime"
import {
  Anchors,
  ChatNavigation,
  Composer,
  ConversationState,
  definePlugin,
  mount,
  type NewChatSubmission,
  Slots,
  type Support,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Exit, Schema, Scope } from "effect"

import { chatRoute, from, to } from "../fixtures/chat-route.ts"
import { FOLDER, newChatScreen } from "../fixtures/new-chat-screen.ts"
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

const VERIFIED = "26.1209.22210"

const start = async (appVersion: string, ...plugins: ReadonlyArray<Plugin>) => {
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  const adapter = makeCodexAdapter({ bridge: fakeBridge().bridge, windowPanel: null })
  await act(() =>
    Effect.runPromise(
      Effect.forEach([adapter, ...plugins], (plugin) =>
        host.load(plugin, plugin === adapter ? { appVersion, settings: {} } : {}),
      ),
    ),
  )
  return { host, close: () => act(() => Effect.runPromise(Scope.close(scope, Exit.void))) }
}

const Folder = ({ cwd }: { readonly cwd: string | null }) => <span>{cwd}</span>

const holder = (answer: (sent: number) => Effect.Effect<boolean> = () => Effect.succeed(true)) => {
  const sent: NewChatSubmission[] = []
  const supports: Array<Support | { readonly _tag: "Mounted" }> = []
  const handler = (submission: NewChatSubmission) =>
    Effect.suspend(() => {
      sent.push(submission)
      return answer(sent.length)
    })
  const plugin = definePlugin({
    id: "new-chat-test",
    inject: [Composer, Slots],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const composer = yield* Composer
        const first = yield* composer.claimNewChat(handler)
        const second = yield* composer.claimNewChat(handler)
        supports.push(first, second, yield* mount(Anchors.NewChat.Setup, Folder))
      }),
  })
  return { plugin, sent, supports }
}

const text = (editor: HTMLElement) => editor.textContent.trim()

test("the setup row hosts the anchor after the project, with the folder a local chat would use", async () => {
  const screen = newChatScreen()
  const probe = holder()
  const { close } = await start(VERIFIED, probe.plugin)
  try {
    expect(probe.supports.map((support) => support._tag)).toEqual([
      "Supported",
      "Unsupported",
      "Mounted",
    ])
    const order = [...screen.row.children].map((child) => child.id || child.tagName.toLowerCase())
    expect(order).toEqual(["button", "div", "div", "more"])
    expect(screen.row.children[2]?.textContent).toBe(FOLDER)
  } finally {
    await close()
  }
})

test("keyboard and click share one pending send, and only acceptance clears the draft", async () => {
  const screen = newChatScreen()
  const firstReply = Promise.withResolvers<void>()
  const probe = holder((sent) =>
    sent === 1
      ? Effect.promise(() => firstReply.promise).pipe(Effect.andThen(Effect.die("handler failed")))
      : Effect.succeed(sent === 3),
  )
  const { host, close } = await start(VERIFIED, probe.plugin)
  const click = () =>
    act(() => {
      screen.send.click()
      return Promise.resolve()
    })
  try {
    expect(screen.emitter.emit("submit", {})).toBe(true)
    screen.send.click()
    expect(probe.sent).toEqual([
      { text: "Retrouver mon brouillon", cwd: FOLDER, model: "gpt-test" },
    ])
    expect(text(screen.editor)).toBe("Retrouver mon brouillon")
    await act(() => {
      firstReply.resolve()
      return firstReply.promise
    })
    expect(text(screen.editor)).toBe("Retrouver mon brouillon")

    await click()
    expect(probe.sent).toHaveLength(2)
    expect(text(screen.editor)).toBe("Retrouver mon brouillon")
    await click()
    expect(probe.sent).toHaveLength(3)
    expect(text(screen.editor)).toBe("")
    expect(screen.native).toEqual({ submits: 0, clicks: 0 })
    screen.emitter.emit("change")
    await act(() => Effect.runPromise(host.unload(probe.plugin.id)))
    expect(Object.hasOwn(screen.emitter, "emit")).toBe(false)
    screen.emitter.emit("submit", {})
    screen.send.click()
    expect(screen.native).toEqual({ submits: 1, clicks: 1 })
    expect(probe.sent).toHaveLength(3)
  } finally {
    firstReply.resolve()
    await close()
  }
})

test("a build without a known new-chat screen never holds the send", async () => {
  const screen = newChatScreen()
  const probe = holder()
  const { close } = await start("26.1201.41126", probe.plugin)
  try {
    expect(probe.supports.map((support) => support._tag)).toEqual([
      "Unsupported",
      "Unsupported",
      "Unsupported",
    ])
    expect(screen.emitter.emit("submit", {})).toBe(true)
    expect(screen.native.submits).toBe(1)
  } finally {
    await close()
  }
})

type Check = Effect.Effect<void, never, ChatNavigation | ConversationState>
const navigate = async (run: Check) => {
  const probe = definePlugin({
    id: "route-test",
    inject: [ChatNavigation, ConversationState],
    config: Schema.Struct({}),
    setup: () => run,
  })
  const { close } = await start(VERIFIED, probe)
  await close()
}

test("the new-chat screen opens a created chat, only from its own route and while no chat shows", async () => {
  const route = chatRoute()
  route.row.remove()
  route.location.pathname = "/settings/general-settings"
  route.install((path) => {
    route.location.pathname = path
    document.body.append(route.row)
    route.show(to)
  })
  await navigate(
    Effect.gen(function* () {
      const navigation = yield* ChatNavigation
      const { current } = yield* ConversationState
      expect(current.get().chatId).toBeNull()
      expect((yield* navigation.open({ from: null, to }))._tag).toBe("Unsupported")
      route.location.pathname = "/"
      expect((yield* navigation.open({ from: null, to }))._tag).toBe("Supported")
      expect(current.get().chatId).toBe(to)
      expect((yield* navigation.open({ from: null, to: from }))._tag).toBe("Unsupported")
    }),
  )
  expect(route.calls).toEqual(["/local/" + to])
})

test("late acceptance keeps changes typed while the new chat is starting", async () => {
  const screen = newChatScreen()
  const pending = Promise.withResolvers<boolean>()
  const probe = holder(() => Effect.promise(() => pending.promise))
  const { close } = await start(VERIFIED, probe.plugin)
  try {
    screen.send.click()
    expect(probe.sent).toHaveLength(1)
    screen.editor.textContent = "A second thought"
    await act(async () => {
      pending.resolve(true)
      await pending.promise
    })
    expect(text(screen.editor)).toBe("A second thought")
  } finally {
    pending.resolve(false)
    await close()
  }
})
