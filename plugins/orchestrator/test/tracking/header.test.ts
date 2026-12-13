import { afterAll, afterEach, expect, spyOn, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

import { child } from "../turns.ts"

GlobalRegistrator.register()
const { testCore } = await import("@chatgpt-mod/sdk/testing")
const { Anchors, definePlugin, Tabs } = await import("@chatgpt-mod/sdk")
const { act, within, fireEvent } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { click, required } = await import("../fixture.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const ticket = "orchestrator/ticket"
const start = async (unsupported: string[] = [], delay?: Promise<void>) => {
  const core = testCore({
    unsupported,
    sessions: {
      read: (id) => Effect.succeed(child(id, { parentThreadId: null })),
    },
  })
  core.composer.draft.set("Brouillon initial")
  let openings = 0
  const delayedHost = definePlugin({
    id: "delayed-host",
    inject: [Tabs],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const tabs = yield* Tabs
        if (!delay) return
        const open = tabs.open
        const opening = spyOn(tabs, "open").mockImplementation((...args) => {
          openings += 1
          return Effect.promise(() => delay).pipe(Effect.andThen(open(...args)))
        })
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            opening.mockRestore()
          }),
        )
      }),
  })
  const { close } = await core.start(delayedHost, plugin)
  core.showChat("A")
  const header = within(required(core.anchor(Anchors.Window.TitleBar.id)))
  const button = () => header.getByRole("button", { name: /^(Orchestrator|Suivi)$/u })
  const toggle = () => click(button())
  return { core, close, toggle, button, openings: () => openings }
}

for (const mode of ["tab", "side"]) {
  test(`the title bar opens, closes and reopens tracking in the ${mode} without granting access`, async () => {
    const { core, close, toggle, button } = await start(mode === "side" ? ["tabs"] : [])
    const inspector = () => (mode === "side" ? core.panel(ticket) : core.tabs.tab(ticket))
    try {
      expect(button().getAttribute("aria-expanded")).toBe("false")
      await toggle()
      expect(button().getAttribute("aria-expanded")).toBe("true")
      expect(inspector()?.textContent).toContain("Exécution bloquée")
      await toggle()
      expect(inspector()).toBeNull()
      expect(button().getAttribute("aria-expanded")).toBe("false")
      await toggle()
      expect(inspector()?.textContent).toContain("Exécution bloquée")
      expect(core.composer.draft.get()).toBe("Brouillon initial")
      expect(core.notices).toEqual([])
    } finally {
      await close()
    }
  })
}

test("the header reveals an inactive inspector in split view and only closes that tab", async () => {
  const { core, close, toggle, button } = await start()
  try {
    await toggle()
    const inspector = within(required(core.tabs.tab(ticket)))
    await click(inspector.getByRole("button", { name: /^Voir tous les tickets/u }))
    const overview = "orchestrator/tickets"
    expect(core.tabs.view().active).toBe(overview)
    expect(button().getAttribute("aria-expanded")).toBe("false")
    await toggle()
    expect(core.tabs.view()).toMatchObject({ active: ticket, fullView: false })
    expect(core.tabs.view().tabs).toHaveLength(2)
    await toggle()
    expect(core.tabs.view().active).toBe(overview)
    expect(core.tabs.tab(ticket)).toBeNull()
  } finally {
    await close()
  }
})

test("a second click during opening folds the inspector once it becomes visible", async () => {
  const ready = Promise.withResolvers<void>()
  const { core, close, toggle, button, openings } = await start([], ready.promise)
  try {
    await toggle()
    await toggle()
    await act(async () => {
      ready.resolve()
      await ready.promise
    })
    expect(core.tabs.view().tabs).toHaveLength(0)
    expect(openings()).toBe(1)
    expect(button().getAttribute("aria-expanded")).toBe("false")
  } finally {
    await close()
  }
})

test("a chat change discards pending fallback and queued clicks from the previous chat", async () => {
  const ready = Promise.withResolvers<void>()
  const { core, close, toggle, openings } = await start(["tabs"], ready.promise)
  try {
    await toggle()
    await toggle()
    core.showChat("B")
    await act(async () => {
      ready.resolve()
      await ready.promise
    })
    expect(core.panel(ticket)).toBeNull()
    expect(openings()).toBe(1)
    await toggle()
    expect(core.panel(ticket)?.textContent).toContain("Exécution bloquée")
    expect(core.conversation.get().chatId).toBe("B")
    expect(core.composer.draft.get()).toBe("Brouillon initial")
    expect(core.notices).toEqual([])
  } finally {
    await close()
  }
})

test("a title-bar release without click opens once and normal clicks never double-toggle", async () => {
  const { close, button, toggle, core } = await start()
  const mouse = { pointerType: "mouse", pointerId: 1, button: 0 }
  const gesture = (withClick: boolean, cancel = false) =>
    act(async () => {
      const target = button()
      fireEvent.pointerDown(target, mouse)
      if (cancel) fireEvent.pointerCancel(target, mouse)
      fireEvent.pointerUp(target, mouse)
      if (withClick) fireEvent.click(target, { detail: 1 })
      await Promise.resolve()
    })
  try {
    await gesture(false, true)
    expect(core.tabs.view().tabs).toHaveLength(0)
    await gesture(false)
    expect(button().title).toBe("Fermer le suivi")
    expect(core.tabs.view().active).toBe(ticket)
    await gesture(true)
    expect(button().title).toBe("Afficher le suivi de cette discussion")
    expect(core.tabs.view().tabs).toHaveLength(0)
    await toggle()
    expect(core.tabs.view().active).toBe(ticket)
  } finally {
    await close()
  }
})
