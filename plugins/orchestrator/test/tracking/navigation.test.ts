import { afterAll, afterEach, expect, test } from "bun:test"

import type { Sessions } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { child } from "../turns.ts"

GlobalRegistrator.register()
const { testCore } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { act, within } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { click, required } = await import("../fixture.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const ticket = "orchestrator/ticket"
const overview = "orchestrator/tickets"
const button = (view: HTMLElement, name: string) => within(view).getByRole("button", { name })
const request = (view: HTMLElement) => click(button(view, "Session protégée distincte"))
const receipt = (chatId: string) => ({ status: "protected", chatId, reason: "" }) as const

interface Scenario {
  readonly unsupported?: readonly string[]
  readonly create?: Sessions["Service"]["createProtected"]
  readonly verified?: boolean
}

const open = async ({
  unsupported = [],
  create = () => Effect.succeed(receipt("B")),
  verified = true,
}: Scenario = {}) => {
  const calls: string[] = []
  const unexpected = () => {
    calls.push("unexpected operation")
    return Effect.die("unexpected operation")
  }
  const core = testCore({
    unsupported,
    sessions: {
      read: (id) => Effect.promise(() => Promise.resolve(child(id, { parentThreadId: null }))),
      createProtected: (id) => {
        calls.push("create " + id)
        return create(id)
      },
      protection: (id) =>
        Effect.promise(() =>
          Promise.resolve(
            id === "B" && verified
              ? receipt(id)
              : ({ status: "blocked", chatId: id, reason: "Parent non protégé." } as const),
          ),
        ),
      requireDelegation: (id) =>
        Effect.sync(() => {
          calls.push("reserve " + id)
        }),
      startTurn: unexpected,
      steerTurn: unexpected,
      requestAgent: unexpected,
      spawnChild: unexpected,
      resume: unexpected,
    },
  })
  core.composer.draft.set("Brouillon initial")
  const { close } = await core.start(plugin)
  core.showChat("A")
  await click(button(required(core.anchor(Anchors.Window.TitleBar.id)), "Orchestrator"))
  const inspector = required(core.tabs.tab(ticket) ?? core.panel(ticket))
  return { core, close, calls, inspector }
}

test("explicit successful creation focuses tracking on the new chat without a business turn", async () => {
  const { core, close, calls, inspector } = await open()
  try {
    await click(button(inspector, "Voir tous les tickets"))
    expect(core.tabs.view().active).toBe(overview)
    expect(calls).toEqual([])
    await request(required(core.tabs.tab(overview)))
    expect(core.conversation.get().chatId).toBe("B")
    expect(core.tabs.view().active).toBe(ticket)
    expect(inspector.textContent).not.toContain("Exécution bloquée")
    expect(inspector.textContent).toContain("confirmez l’accès au dépôt")
    expect(calls).toEqual(["create A", "reserve B"])
    expect(core.notices).toEqual([])

    core.showChat("A")
    expect(inspector.textContent).toContain("Parent non protégé.")
    expect(core.composer.draft.get()).toBe("Brouillon initial")
    expect(calls).toEqual(["create A", "reserve B"])
  } finally {
    await close()
  }
})

test("a receipt never authorizes the target if the new chat fails the protection check", async () => {
  const { core, close, calls, inspector } = await open({ verified: false })
  try {
    await request(inspector)
    expect(core.conversation.get().chatId).toBe("B")
    expect(inspector.textContent).toContain("Parent non protégé.")
    expect(calls).toEqual(["create A"])
  } finally {
    await close()
  }
})

test("navigation failure leaves the source intact and a retry reuses the created chat", async () => {
  const { core, close, calls, inspector } = await open({ unsupported: ["chatNavigation"] })
  try {
    await request(inspector)
    expect(inspector.textContent).toContain(
      "Session créée. Revenez au chat d’origine pour réessayer l’ouverture.",
    )
    expect(inspector.textContent).not.toContain("unavailable")
    await request(inspector)
    expect(calls).toEqual(["create A"])
    expect(core.conversation.get().chatId).toBe("A")
    expect(core.composer.draft.get()).toBe("Brouillon initial")
    expect(inspector.textContent).toContain("Parent non protégé.")
  } finally {
    await close()
  }
})

test("switching away during creation never steals focus, returning permits a navigation-only retry", async () => {
  const ready = Promise.withResolvers<void>()
  const { core, close, calls, inspector } = await open({
    create: () =>
      Effect.promise(async () => {
        await ready.promise
        return receipt("B")
      }),
  })
  try {
    await request(inspector)
    expect(button(inspector, "Session protégée distincte").hasAttribute("disabled")).toBe(true)
    core.showChat("C")
    await act(async () => {
      ready.resolve()
      await ready.promise
    })
    expect(core.conversation.get().chatId).toBe("C")
    expect(core.notices.at(-1)?.title).toContain("Revenez au chat d’origine")
    expect(calls).toEqual(["create A"])
    core.showChat("A")
    await request(inspector)
    expect(core.conversation.get().chatId).toBe("B")
    expect(calls).toEqual(["create A", "reserve B"])
  } finally {
    await close()
  }
})

test("a same-chat receipt is rejected without opening or authorizing anything", async () => {
  const { core, close, calls, inspector } = await open({
    create: (id) => Effect.succeed(receipt(id)),
  })
  try {
    await request(inspector)
    expect(core.conversation.get().chatId).toBe("A")
    expect(inspector.textContent).toContain("Création de la session impossible.")
    expect(calls).toEqual(["create A"])
  } finally {
    await close()
  }
})

test("the side panel follows the new chat when tabs are unavailable", async () => {
  const { core, close, calls, inspector } = await open({ unsupported: ["tabs"] })
  try {
    await request(inspector)
    expect(core.conversation.get().chatId).toBe("B")
    expect(core.panel(ticket)?.textContent).toContain("confirmez l’accès au dépôt")
    expect(calls).toEqual(["create A", "reserve B"])
    expect(core.notices).toEqual([])
  } finally {
    await close()
  }
})

test("a folder-only thread resolves its project before the board binds the tracker", async () => {
  let refreshed = false
  let reads = 0
  const core = testCore({
    sessions: {
      read: (id) =>
        Effect.sync(() => {
          reads++
          // The sidebar learns the project when the chat appears, before openBatch reads again.
          return child(id, {
            parentThreadId: null,
            projectId: refreshed || reads > 1 ? "stable" : null,
          })
        }),
      protection: (id) => Effect.succeed(receipt(id)),
      requireDelegation: () => Effect.void,
    },
  })
  core.workspace.refresh = Effect.sync(() => {
    refreshed = true
  })
  const host = await core.start(plugin)
  try {
    core.showChat("A")
    const header = required(core.anchor(Anchors.Window.TitleBar.id))
    await click(button(header, "Orchestrator"))
    const tab = required(core.tabs.tab(ticket))
    expect(refreshed).toBe(true)
    expect(tab.textContent).not.toContain("Le projet de la conversation a changé")
    expect(tab.textContent).toContain("Ajoutez un ticket")
  } finally {
    await host.close()
    core.dispose()
  }
})
