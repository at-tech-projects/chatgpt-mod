import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { checks, development, review, specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { fireEvent, within, waitFor } = await import("@testing-library/react")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const capable = () => createCodexSimulator({ allowProtectedSession: true, allowWorktrees: true })
type Simulator = ReturnType<typeof capable>
test("ordinary Codex permits ticket preparation without work or an implicit change of chat", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const ui = await open(sim)
  try {
    await ui.create("Synchroniser un document")
    expect(ui.find("Lancer").hasAttribute("disabled")).toBe(true)
    await ui.press("Session protégée distincte")
    expect(ui.core.conversation.get().chatId).toBe("chat")
    expect(ui.core.composer.draft.get()).toBe("Brouillon intact")
    expect(sim.server.created).toEqual([])
    expect(sim.server.turns).toEqual([])
    expect(sim.trees.active()).toEqual([])
  } finally {
    await ui.close()
  }
})

test("a ticket survives a host restart, a failed check and a full correction loop on a single branch", async () => {
  const sim = capable()
  const first = await open(sim)
  let parent: string
  try {
    await first.create("Conserver le brouillon")
    parent = await first.protect()
    expect(first.panel().textContent).toContain("Conserver le brouillon")
    await first.press("Lancer")
    const spec = callAt(sim, 0)
    expect(sim.server.thread(spec.threadId).parentThreadId).toBe(parent)
    expect(spec.cwd).not.toBe(sim.server.thread(parent).cwd)
    const event = await first.finish(spec.threadId, specification("Conserver le texte par chat."))
    await first.emit(event)
    await first.press("Valider")
    await first.emit({ kind: "closed", threadId: spec.threadId })
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.trees.released).toHaveLength(0)
    const removed = await first.destroy(spec.threadId)
    await first.emit(removed)
    expect(sim.server.turns).toHaveLength(2)
    expect(callAt(sim, 1).text).toContain("Conserver le texte par chat.")
  } finally {
    await first.close()
  }

  const ui = await open(sim, parent)
  try {
    expect(sim.server.turns).toHaveLength(2)
    const branch = sim.trees.active()[0]?.branch
    const deliver = async (index: number, revision: string) => {
      const { threadId } = callAt(sim, index)
      expect(sim.trees.active()[0]?.branch).toBe(branch)
      sim.trees.commit(threadId, revision)
      await ui.finish(threadId, development(revision))
      await ui.destroy(threadId)
    }
    const verify = async (index: number, revision: string, code: number) => {
      const { threadId, text } = callAt(sim, index)
      expect(text).toContain(revision)
      expect(sim.trees.head(threadId)).toBe(revision)
      await ui.finish(threadId, { items: checks(revision, code).items ?? [] })
      await ui.destroy(threadId)
    }
    await deliver(1, "aaaaaaa")
    await verify(2, "aaaaaaa", 1)
    expect(callAt(sim, 3).text).toContain("case 12")
    await deliver(3, "bbbbbbb")
    await verify(4, "bbbbbbb", 0)
    const last = callAt(sim, 5)
    expect(last.text).toContain("bbbbbbb")
    await ui.finish(last.threadId, review("bbbbbbb", true))
    await ui.destroy(last.threadId)
    await waitFor(() => {
      expect(ui.panel().textContent).toContain("Terminé")
    })
    expect(sim.server.turns).toHaveLength(6)
    expect(new Set(sim.server.turns.map((entry) => entry.threadId)).size).toBe(6)
    expect(sim.server.thread(parent).turns).toEqual([])
    expect(sim.server.thread("chat").turns).toEqual([])
    expect(sim.trees.active()).toEqual([])
    expect(sim.trees.released).toHaveLength(6)
  } finally {
    await ui.close()
  }
})

test("two tickets stay isolated when completed out of order and while a third waits", async () => {
  const sim = capable()
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    await click(settings.getByRole("button", { name: "Réduire le nombre de tâches" }))
    await click(settings.getByRole("button", { name: "Enregistrer" }))
    await ui.protect()
    await ui.create("Alpha")
    await ui.create("Beta")
    await ui.create("Gamma")
    const form = await ui.add("Préparer un lot")
    for (const checkbox of form.getAllByRole("checkbox")) fireEvent.click(checkbox)
    await click(form.getByRole("button", { name: "Lancer 3 tickets" }))
    expect(sim.server.turns).toHaveLength(2)
    const a = callAt(sim, 0)
    const b = callAt(sim, 1)
    expect(a.cwd).not.toBe(b.cwd)
    expect(new Set(sim.trees.active().map((tree) => tree.branch)).size).toBe(2)
    const event = await ui.finish(b.threadId, specification("Spec B"))
    expect(sim.server.turns).toHaveLength(3)
    await ui.emit(event)
    await ui.emit({ ...event, threadId: a.threadId })
    expect(sim.server.thread(a.threadId).status.type).toBe("active")
    expect(sim.server.turns).toHaveLength(3)
    expect(new Set(sim.server.turns.map((entry) => entry.text)).size).toBe(3)
    expect(sim.trees.released).toEqual([])
  } finally {
    await ui.close()
  }
})

const begin = async (sim: Simulator) => {
  const ui = await open(sim)
  try {
    await ui.create("Un cas témoin")
    const parent = await ui.protect()
    await ui.press("Lancer")
    return { ...ui, parent }
  } catch (error) {
    await ui.close()
    throw error
  }
}

test("revoking protection while a card is open prevents any new dispatch", async () => {
  const sim = capable()
  const ui = await begin(sim)
  try {
    const { threadId } = callAt(sim, 0)
    await ui.finish(threadId, specification("Proposition"))
    sim.server.revoke(ui.parent)
    await ui.press("Valider")
    expect(ui.panel().textContent).toContain("Exécution bloquée")
    await ui.destroy(threadId)
    await ui.press("Actualiser")
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.server.created).toHaveLength(2)
    expect(sim.trees.active()).toEqual([])
  } finally {
    await ui.close()
  }
})

test.each(["spawnChild", "startTurn"] as const)(
  "a lost %s reply cannot be replayed on refresh or restart",
  async (method) => {
    const sim = capable()
    sim.server.loseNextReply(method)
    const ui = await begin(sim)
    try {
      expect(ui.panel().textContent).toContain("non confirmé")
      await ui.press("Actualiser")
    } finally {
      await ui.close()
    }
    const next = await open(sim, ui.parent)
    try {
      await next.press("Actualiser")
      expect(sim.server.created).toHaveLength(2)
      expect(sim.server.turns).toHaveLength(method === "spawnChild" ? 0 : 1)
      expect(sim.server.thread(ui.parent).turns).toEqual([])
    } finally {
      await next.close()
    }
  },
)

test("steering, pause, resume and stop address the original turn until explicit interruption", async () => {
  const sim = capable()
  const ui = await begin(sim)
  try {
    const call = callAt(sim, 0)
    await ui.press("Préciser à l’agent")
    const dialog = within(within(document.body).getByRole("dialog"))
    fireEvent.change(dialog.getByLabelText("Précision"), {
      target: { value: "Vérifier le clavier" },
    })
    await click(dialog.getByRole("button", { name: "Envoyer" }))
    expect(sim.server.steering).toEqual([{ ...call, text: "Vérifier le clavier" }])
    await ui.press("Pause")
    expect(sim.server.interrupts).toEqual([])
    await ui.press("Reprendre")
    await ui.press("Arrêter")
    await click(within(document.body).getByRole("button", { name: "Confirmer l’arrêt" }))
    expect(sim.server.interrupts).toEqual([call.turnId])
    expect(sim.trees.released).toEqual([])
    await ui.finish(call.threadId, { status: "interrupted", items: [] })
    await ui.destroy(call.threadId)
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.trees.released).toEqual([call.threadId])
    expect(ui.panel().textContent).toContain("Arrêt")
  } finally {
    await ui.close()
  }
})

test("a dirty worktree survives destruction, then a clean restart releases it exactly once", async () => {
  const sim = capable()
  const ui = await begin(sim)
  const { threadId } = callAt(sim, 0)
  try {
    await ui.finish(threadId, specification("Proposition"))
    await ui.press("Valider")
    sim.trees.dirty(threadId)
    await ui.destroy(threadId)
    expect(sim.trees.released).toEqual([])
    expect(sim.server.turns).toHaveLength(1)
    expect(ui.panel().textContent).toContain("Worktree conservé")
  } finally {
    await ui.close()
  }
  sim.trees.dirty(threadId, false)
  const next = await open(sim, ui.parent)
  try {
    await waitFor(() => {
      expect(sim.trees.released).toEqual([threadId])
    })
    await next.press("Actualiser")
    expect(sim.server.turns).toHaveLength(2)
    expect(sim.trees.active()[0]?.id).toBe(callAt(sim, 1).threadId)
  } finally {
    await next.close()
  }
})

test("compaction is scoped to the protected chat and re-arms only after context drops", async () => {
  const sim = capable()
  const ui = await open(sim)
  try {
    const parent = await ui.protect()
    const usage = (threadId: string, turnId: string, totalTokens: number) => {
      const sample = {
        totalTokens,
        inputTokens: totalTokens,
        outputTokens: 0,
        reasoningOutputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteInputTokens: 0,
      }
      return ui.emit({
        kind: "token-usage",
        threadId,
        turnId,
        total: sample,
        last: sample,
        modelContextWindow: 100,
      })
    }
    await usage("chat", "other", 98)
    await usage(parent, "small", 74)
    expect(sim.server.compactions).toEqual([])
    await usage(parent, "high", 75)
    await usage(parent, "high", 91)
    expect(sim.server.compactions).toEqual([parent])
    const event = { kind: "compacted", threadId: parent, turnId: "compact-1" } as const
    await ui.emit(event)
    await ui.emit(event)
    await usage(parent, "next", 78)
    expect(sim.server.compactions).toEqual([parent])
    await usage(parent, "low", 30)
    await usage(parent, "full", 90)
    expect(sim.server.compactions).toEqual([parent, parent])
    expect(sim.server.turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test("switching between three project sources never migrates a ticket or starts an agent", async () => {
  const sim = createCodexSimulator()
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    const source = async (name: string, repo?: string) => {
      await click(settings.getByRole("combobox", { name: "Source des tickets" }))
      await click(within(document.body).getByRole("option", { name: new RegExp(`^${name}`, "u") }))
      if (repo !== undefined)
        fireEvent.change(settings.getByLabelText("Dépôt GitHub"), { target: { value: repo } })
      await click(settings.getByRole("button", { name: "Enregistrer" }))
    }
    await ui.create("Local uniquement")
    await source("Markdown")
    expect(ui.panel().textContent).not.toContain("Local uniquement")
    await ui.create("Document uniquement")
    await source("GitHub Issues", "exemple/projet")
    expect(ui.panel().textContent).not.toContain("Document uniquement")
    await ui.create("Issue simulée")
    await source("SQLite local")
    expect(ui.panel().textContent).toContain("Local uniquement")
    expect(ui.panel().textContent).not.toContain("Issue simulée")
    await source("GitHub Issues", "exemple/projet")
    expect(ui.panel().textContent).toContain("Issue simulée")
    expect(sim.server.created).toEqual([])
    expect(sim.server.turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test("granting a workspace separately enables launching only on the verified chat", async () => {
  const sim = createCodexSimulator({ allowProtectedSession: true })
  const ui = await open(sim)
  try {
    await ui.create("Accès explicite")
    await ui.protect()
    await ui.press("Lancer")
    expect(ui.panel().textContent).toContain("Accès au dépôt indisponible")
    expect(sim.trees.accessRequests).toEqual([])
    expect(sim.server.turns).toEqual([])
    sim.trees.authorize(true)
    await ui.press("Actualiser")
    await ui.press("Lancer")
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.trees.active()[0]?.id).toBe(callAt(sim, 0).threadId)
  } finally {
    await ui.close()
  }
})

test("an explicit local guard keeps the original chat separate and assigns the task only in the checkout", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await open(sim)
  try {
    await ui.create("Guarded ticket")
    expect(sim.server.created).toEqual([])
    expect(ui.find("Lancer").hasAttribute("disabled")).toBe(true)
    await ui.press("Actualiser")
    expect(sim.trees.accessRequests).toEqual([])
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    const root = ui.core.conversation.get().chatId
    if (root === null || root === "chat") throw new Error(ui.panel().textContent)
    expect(ui.panel().textContent).toContain("Contrôle local actif")
    await ui.press("Actualiser")
    expect(sim.trees.accessRequests).toEqual([])
    await ui.press("Lancer")
    expect(sim.trees.accessRequests).toEqual([
      {
        plugin: "orchestrator",
        projectId: "project",
        chatId: root,
        cwd: sim.server.thread(root).cwd,
      },
    ])
    expect(ui.panel().textContent).not.toContain("confirmez l’accès au dépôt")
    const child = callAt(sim, 0)
    expect(sim.server.thread(child.threadId).parentThreadId).toBe(root)
    expect(sim.trees.active()[0]?.cwd).toBe(child.cwd)
    expect(sim.server.thread(root).turns).toHaveLength(1)
    expect(sim.server.thread(root).turns[0]?.items.map((item) => item.kind)).toEqual([
      "agent-dispatch",
      "agent-call",
    ])
    expect(JSON.stringify(sim.server.thread(root).turns)).not.toContain("Guarded ticket")
    expect(sim.server.thread("chat").turns).toHaveLength(0)
    sim.server.revoke(root)
    await ui.finish(child.threadId, specification("Terminé"))
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.trees.accessRequests).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

test("cold re-entry from the source reuses the saved chat and never starts work", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true })
  const first = await open(sim)
  try {
    await click(within(first.panel()).getByText("Session distincte avec contrôle local"))
    await first.press("Créer la session encadrée")
  } finally {
    await first.close()
  }
  const [id] = sim.server.created
  if (id === undefined) throw new Error("Missing session")
  sim.server.unload(id)
  const next = await open(sim)
  try {
    await click(within(next.panel()).getByText("Session distincte avec contrôle local"))
    await next.press("Reprendre la dernière session")
    expect(next.core.conversation.get().chatId).toBe(id)
    expect(sim.server.created).toEqual([id])
    expect(sim.server.turns).toEqual([])
  } finally {
    await next.close()
  }
})
