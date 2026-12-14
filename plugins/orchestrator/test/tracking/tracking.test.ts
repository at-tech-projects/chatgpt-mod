import { afterEach, afterAll, expect, test } from "bun:test"

import type { WorktreeReply } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

import { child, specification } from "../turns.ts"

GlobalRegistrator.register()
const { testCore, fakeStorage, fakeTrackers } = await import("@chatgpt-mod/sdk/testing")
const { Anchors, definePlugin, Tabs } = await import("@chatgpt-mod/sdk")
const { icons } = await import("@chatgpt-mod/ui")
const { act, fireEvent, within } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { click, required, emit } = await import("../fixture.ts")
const { fixture } = await import("../batch/fixture.ts")
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const shared = () => ({ storage: fakeStorage(), trackers: fakeTrackers({ pageSize: 1 }) })
const open = async (
  data = shared(),
  unsupported: string[] = [],
  host: Parameters<typeof testCore>[0] = {},
) => {
  const events: string[] = []
  const core = testCore({
    ...data,
    unsupported,
    sessions: {
      read: (id) =>
        Effect.succeed(
          child(id, { projectId: id === "B" ? "other" : "project", parentThreadId: null }),
        ),
      createProtected: (chatId) =>
        Effect.sync(() => {
          events.push("create " + chatId)
          return { status: "blocked" as const, chatId, reason: "Impossible sur ce build." }
        }),
      startTurn: () => Effect.die("unexpected dispatch"),
      requestAgent: () => Effect.die("unexpected agent"),
    },
    ...host,
  })
  core.workspace.projects.set({
    status: "ready",
    value: [{ id: "project", name: "Atlas", roots: ["/project"] }],
  })
  core.composer.draft.set("À conserver")
  let tabs: Effect.Success<typeof Tabs>
  const tabDriver = definePlugin({
    id: "tab-driver",
    inject: [Tabs],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        tabs = yield* Tabs
      }),
  })
  const { close } = await core.start(tabDriver, plugin)
  const activateTab = async (id: string) => {
    await act(() => Effect.runPromise(tabs.activate(id)))
  }
  core.showChat("A")
  const header = required(core.anchor(Anchors.Window.TitleBar.id))
  await click(within(header).getByRole("button", { name: "Orchestrator" }))
  const inspect = required(
    core.tabs.tab("orchestrator/ticket") ?? core.panel("orchestrator/ticket"),
  )
  const button = (name: string) => within(inspect).getByRole("button", { name })
  const settings = within(required(core.anchor(Anchors.Settings.Section.id)))
  const choose = async (name: string) => {
    await click(settings.getByRole("combobox", { name: "Source des tickets" }))
    await click(within(document.body).getByRole("option", { name: new RegExp(`^${name}`, "u") }))
    await click(settings.getByRole("button", { name: "Enregistrer" }))
  }
  return { core, close, events, inspect, settings, choose, button, activateTab }
}

const title = async (value: string, name = "Créer") => {
  const form = within(within(document.body).getByRole("dialog"))
  fireEvent.change(form.getByLabelText("Titre"), { target: { value } })
  await click(form.getByRole("button", { name }))
}

const create = async (ui: Awaited<ReturnType<typeof open>>, value: string) => {
  await click(ui.button("Ajouter"))
  await click(within(document.body).getByRole("menuitem", { name: "Nouveau ticket" }))
  await title(value)
}

test("Tickets keeps filters and the chat draft across full screen and native tab switches", async () => {
  const ui = await open()
  try {
    expect(ui.inspect.textContent).toContain("Exécution bloquée")
    expect(ui.inspect.textContent).toContain("Protection non simulée.")
    expect(ui.inspect.textContent).not.toContain("confirmez l’accès au dépôt")
    expect(within(ui.inspect).queryByText("project")).toBeNull()
    await click(ui.button("Session protégée distincte"))
    expect(ui.events).toEqual(["create A"])
    expect(ui.inspect.textContent).toContain("Impossible sur ce build.")
    await create(ui, "Premier ticket")
    expect(ui.button("Lancer").hasAttribute("disabled")).toBe(true)
    await click(ui.button("Modifier le ticket"))
    await title("Premier corrigé", "Enregistrer")

    const tracking = "orchestrator/ticket"
    const tickets = "orchestrator/tickets"
    const { tabs } = ui.core
    expect(tabs.view()).toMatchObject({ active: tracking, fullView: false })
    const showTickets = ui.button("Voir tous les tickets")
    expect(showTickets.innerHTML).toContain(icons.board)
    await click(showTickets)
    expect(tabs.view()).toMatchObject({ active: tickets, fullView: false })
    const panel = required(tabs.tab(tickets))
    const overview = within(panel)
    expect(panel.textContent).toContain("Premier corrigé")
    expect(ui.core.composer.draft.get()).toBe("À conserver")
    expect(ui.core.conversation.get().chatId).toBe("A")

    const hasBack = () =>
      overview.queryByRole("button", { name: "Retour à la discussion" }) !== null
    expect(hasBack()).toBe(false)
    await click(overview.getByRole("button", { name: "Bloqués" }))
    fireEvent.change(overview.getByLabelText("Rechercher un ticket"), {
      target: { value: "corrigé" },
    })
    expect(overview.queryByRole("button", { name: "Réduire" })).toBeNull()
    await click(overview.getByRole("button", { name: "Plein écran" }))
    expect(tabs.view()).toMatchObject({ active: tickets, fullView: true })
    expect(hasBack()).toBe(false)
    expect(overview.queryByRole("button", { name: "Plein écran" })).toBeNull()
    await click(overview.getByRole("button", { name: "Réduire" }))
    expect(tabs.view()).toMatchObject({ active: tickets, fullView: false })

    await ui.activateTab(tracking)
    expect(tabs.view()).toMatchObject({ active: tracking, fullView: false })
    expect(tabs.tab(tracking)?.textContent).toContain("Premier corrigé")
    await ui.activateTab(tickets)
    expect(tabs.view()).toMatchObject({ active: tickets, fullView: false })
    const restored = within(required(tabs.tab(tickets)))
    expect(restored.getByRole("button", { name: "Bloqués", pressed: true })).toBeDefined()
    expect(restored.getByLabelText("Rechercher un ticket")).toHaveProperty("value", "corrigé")
    expect(ui.core.composer.draft.get()).toBe("À conserver")
    expect(ui.core.conversation.get().chatId).toBe("A")
    expect(ui.events).toEqual(["create A"])
  } finally {
    await ui.close()
  }
})

test("Tickets keeps a return action in the fallback panel without tabs", async () => {
  const ui = await open(shared(), ["tabs"])
  try {
    await click(ui.button("Voir tous les tickets"))
    const overview = within(required(ui.core.panel("orchestrator/tickets")))
    expect(overview.queryByRole("button", { name: "Plein écran" })).toBeNull()
    const header = within(required(ui.core.anchor(Anchors.Window.TitleBar.id)))
    await click(header.getByRole("button", { name: "Suivi" }))
    expect(ui.core.panel("orchestrator/ticket")).toBeNull()
    await click(overview.getByRole("button", { name: "Retour à la discussion" }))
    expect(ui.core.panel("orchestrator/ticket")?.textContent).toContain("Exécution bloquée")
    expect(ui.core.composer.draft.get()).toBe("À conserver")
  } finally {
    await ui.close()
  }
})

test("a completion arriving before the dispatch receipt is observed without refreshing or resending", async () => {
  const f = fixture()
  const host = protectedHost(f)
  let notify: () => void
  const ui = await open(shared(), [], {
    ...host,
    sessions: {
      ...host?.sessions,
      startTurn: (id, text) =>
        f.service.startTurn(id, text).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              f.finish(specification("Cadrage immédiat"))
              notify()
            }),
          ),
        ),
    },
  })
  try {
    notify = () => {
      const first = f.calls[0]
      if (!first) throw new Error("Missing dispatch")
      ui.core.sessions.emit({ kind: "turn-completed", threadId: first.agent, turn: first.turn })
    }
    await create(ui, "Réponse immédiate")
    await click(ui.button("Lancer"))
    expect(ui.button("Relire la spécification")).toBeDefined()
    expect(f.calls).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

test("project preferences isolate source changes, conversations and paged lists across restarts", async () => {
  const data = shared()
  const a = await open(data, ["tabs"])
  try {
    await create(a, "Local un")
    await create(a, "Local deux")
    await a.choose("Markdown")
    expect(a.settings.getByRole("combobox", { name: "Projet" }).textContent).toContain("Atlas")
    expect(a.inspect.textContent).not.toContain("Local")
    await create(a, "Document")
    await act(async () => {
      a.core.showChat("B")
      await Promise.resolve()
    })
    expect(a.inspect.textContent).not.toContain("Document")
  } finally {
    await a.close()
  }
  const b = await open(data)
  try {
    expect(b.inspect.textContent).toContain("Document")
    await b.choose("SQLite local")
    expect(b.inspect.textContent).toContain("Local un")
    expect(b.inspect.textContent).not.toContain("Local deux")
    await click(b.button("Charger plus de tickets"))
    expect(b.inspect.textContent).toContain("Local deux")
  } finally {
    await b.close()
  }
})

test("a stale window cannot write a ticket after a tracker switch", async () => {
  const data = shared()
  const a = await open(data)
  const b = await open(data)
  try {
    await a.choose("Markdown")
    await create(b, "Ancienne source")
    expect(b.inspect.textContent).toContain("La source a changé")
    await a.choose("SQLite local")
    expect(a.inspect.textContent).not.toContain("Ancienne source")
  } finally {
    await b.close()
    await a.close()
  }
})

const protectedHost = (
  f: ReturnType<typeof fixture>,
  confirm?: () => void,
): Parameters<typeof testCore>[0] => {
  const cwds = new Map<string, string>()
  const { protection, requireDelegation, requestAgent, startTurn, listTurns } = f.service
  return {
    sessions: {
      protection,
      requireDelegation,
      requestAgent,
      startTurn,
      listTurns,
      read: (id) =>
        Effect.succeed(
          child(id, {
            parentThreadId: id === "A" ? null : "A",
            cwd: cwds.get(id) ?? "/project",
            projectId: cwds.has(id) ? null : f.options.project,
          }),
        ),
      bindWorktree: (id, cwd) =>
        Effect.sync(() => {
          cwds.set(id, cwd)
        }),
    },
    worktrees: {
      requestAccess: () =>
        Effect.sync(() => {
          confirm?.()
          return "Available" as const
        }),
      execute: (request) =>
        Effect.sync((): WorktreeReply => {
          if (!f.options.authorized) return { _tag: "Error", code: "PermissionDenied" }
          if (request._tag === "Available") return { _tag: "Available" }
          if (request._tag === "Integrate" || !("agentId" in request))
            return { _tag: "Error", code: "InvalidRequest" }
          if (request._tag === "Release") {
            cwds.delete(request.agentId)
            return { _tag: "Released" }
          }
          return {
            _tag: "Ready",
            cwd: "/trees/" + request.agentId,
            branch: request.key,
            head: f.options.head,
          }
        }),
    },
  }
}

test.each(["protection", "project", "access", "tracker"])(
  "a change to %s during confirmation prevents dispatch despite an Available reply",
  async (change) => {
    const f = fixture()
    f.options.authorized = false
    let requests = 0
    const data = {
      storage: fakeStorage(),
      trackers: fakeTrackers({
        failure: () => (change === "tracker" && requests > 0 ? "Unavailable" : undefined),
      }),
    }
    const host = protectedHost(f, () => {
      requests++
      f.options.authorized = change !== "access"
      if (change === "protection") f.options.protected = false
      if (change === "project") f.options.project = "other"
    })
    const ui = await open(data, [], host)
    try {
      await create(ui, "Vérifier le suivi")
      await click(ui.button("Lancer"))
      expect(requests).toBe(1)
      expect(within(ui.inspect).getByRole("alert")).toBeDefined()
      expect(f.provisions).toEqual([])
      expect(f.calls).toEqual([])
    } finally {
      await ui.close()
    }
  },
)

test("the mounted plugin waits for destruction and keeps the accepted spec when its native child disappears", async () => {
  const f = fixture()
  const ui = await open(shared(), [], protectedHost(f))
  try {
    await create(ui, "Produire le rapport")
    await click(ui.button("Lancer"))
    f.finish(specification("Rendre un fichier Markdown."))
    const first = f.calls[0]
    if (!first) throw new Error(ui.inspect.textContent)
    await emit(ui.core, first.agent, first.turn)
    await click(ui.button("Relire la spécification"))
    const dialog = within(document.body).getByRole("dialog", {
      name: /Spécification · .*Produire le rapport/u,
    })
    expect(dialog.textContent).toContain("Rendre un fichier Markdown.")
    await click(within(dialog).getByRole("button", { name: "Valider" }))
    expect(ui.inspect.textContent).toContain("worktree de l’agent child-1")
    const notify = async (kind: "closed" | "deleted") => {
      await act(async () => {
        ui.core.sessions.emit({ kind, threadId: first.agent })
        await Effect.runPromise(Effect.yieldNow)
      })
    }
    await notify("closed")
    expect(f.provisions).toHaveLength(1)
    f.calls.length = 0
    await notify("deleted")
    await notify("deleted")
    expect(f.provisions).toHaveLength(2)
    expect(f.calls.map(({ agent }) => agent)).toEqual(["child-2"])
    expect(f.calls[0]?.text).toContain("Rendre un fichier Markdown.")
  } finally {
    await ui.close()
  }
})
