import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { checks, development, review, specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, fireEvent, waitFor } = await import("@testing-library/react")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const developmentStage = async (guarded = false) => {
  const sim = createCodexSimulator({
    allowProtectedSession: !guarded,
    allowGuardedSession: guarded,
    allowWorktrees: true,
  })
  const ui = await open(sim)
  try {
    await ui.create("Corriger l’addition")
    if (guarded) {
      await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
      await ui.press("Créer la session encadrée")
    } else await ui.protect()
    await ui.press("Lancer")
    const spec = callAt(sim, 0).threadId
    await ui.finish(spec, specification("Vérifier la somme."))
    await ui.press("Valider")
    if (!guarded) await ui.destroy(spec)
    return { sim, ui, dev: callAt(sim, 1).threadId }
  } catch (error) {
    await ui.close()
    throw error
  }
}

test.each(["direct", "requested", "mismatch", "paused"])(
  "guarded worker commit %s and automatic handoff",
  async (mode) => {
    const { sim, ui, dev } = await developmentStage(true)
    try {
      const direct = mode === "direct"
      const revision = direct ? "b".repeat(40) : "1".padStart(40, "0")
      if (direct) sim.trees.commit(dev, revision)
      else sim.trees.dirty(dev)
      if (mode === "paused") await ui.press("Pause")
      await ui.finish(
        dev,
        direct
          ? development(revision)
          : JSON.stringify({
              revision: null,
              commitPaths: [mode === "mismatch" ? "other.txt" : "file.txt"],
              evidence: "Écriture Git refusée.",
            }),
      )
      if (mode === "mismatch") {
        expect(sim.trees.active()[0]?.id).toBe(dev)
        expect(sim.trees.head(dev)).toBe("0".repeat(40))
        expect(sim.server.turns).toHaveLength(2)
        expect(ui.panel().textContent).toContain("diffèrent")
        return
      }
      if (mode === "paused") {
        expect(sim.trees.head(dev)).toBe("0".repeat(40))
        expect(sim.server.turns).toHaveLength(2)
        await ui.press("Reprendre")
      }
      const tests = callAt(sim, 2)
      expect(tests.text).toContain(revision)
      expect(sim.trees.head(tests.threadId)).toBe(revision)
      await ui.finish(tests.threadId, { items: checks(revision, 0).items ?? [] })
      await ui.finish(callAt(sim, 3).threadId, review(revision, true))
      expect(ui.panel().textContent).toContain("Terminé")
      await ui.press("Preuve · Développement")
      expect(ui.panel().textContent).toContain("Commit local vérifié")
      expect(sim.trees.active()).toEqual([])
      expect(sim.trees.released).toEqual(sim.server.turns.map((t) => t.threadId))
    } finally {
      await ui.close()
    }
  },
)

test("the parent digest opens the exact worker in full view, steers that turn and returns to split", async () => {
  const { sim, ui, dev } = await developmentStage(true)
  try {
    const root = ui.core.conversation.get().chatId
    const digest = required(ui.core.anchor(Anchors.Composer.Above.id))
    expect(digest.textContent).toContain("Corriger l’addition")
    await click(within(digest).getByRole("button", { name: "Déplier le pilotage" }))
    await click(within(digest).getByRole("button", { name: "Voir l’agent" }))
    const tab = required(ui.core.tabs.tab("orchestrator/agent"))
    expect(ui.core.tabs.view().fullView).toBe(true)
    expect(ui.core.conversation.get().chatId).toBe(root)
    await waitFor(() => {
      expect(tab.textContent).toContain("Aucune activité")
    })
    expect(tab.textContent).not.toContain("commitPaths")
    await click(within(tab).getByRole("button", { name: "Préciser à l’agent" }))
    const dialog = within(within(document.body).getByRole("dialog"))
    fireEvent.change(dialog.getByLabelText("Précision"), {
      target: { value: "Vérifier le cas négatif" },
    })
    await click(dialog.getByRole("button", { name: "Envoyer" }))
    expect(sim.server.steering).toEqual([
      { ...callAt(sim, 1), threadId: dev, text: "Vérifier le cas négatif" },
    ])
    sim.trees.commit(dev, "abcdef1")
    await ui.finish(dev, development("abcdef1"))
    expect(tab.textContent).toContain("Commit local vérifié")
    expect(tab.textContent).not.toContain("Préciser à l’agent")
    await click(within(tab).getByRole("button", { name: "Retour à l’orchestration" }))
    expect(ui.core.tabs.view().fullView).toBe(false)
    expect(ui.core.composer.draft.get()).toBe("Brouillon intact")
    ui.core.showChat("chat")
    await waitFor(() => {
      expect(digest.textContent).toBe("")
    })
    expect(sim.server.thread("chat").turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test("a later conversation on the worker prevents archival and checkout removal", async () => {
  const { sim, ui, dev } = await developmentStage(true)
  try {
    const revision = "b".repeat(40)
    sim.trees.commit(dev, revision)
    const event = sim.server.finish(dev, development(revision))
    const start = sim.server.service.startTurn
    if (!start) throw new Error("Missing simulator transport")
    await Effect.runPromise(start(dev, "Question indépendante"))
    sim.server.finish(dev, "Nouvelle réponse")
    await ui.emit(event)
    expect(sim.server.thread(dev).status.type).toBe("idle")
    expect(sim.trees.active()[0]?.id).toBe(dev)
    expect(sim.trees.released).not.toContain(dev)
    expect(sim.server.turns).toHaveLength(3)
    expect(ui.panel().textContent).toContain("Copie conservée")
  } finally {
    await ui.close()
  }
})

test("a partial command needs a fresh test on the same commit before review", async () => {
  const { sim, ui, dev } = await developmentStage()
  try {
    const revision = "abc1234"
    sim.trees.commit(dev, revision)
    await ui.finish(dev, development(revision))
    await ui.destroy(dev)
    const tests = callAt(sim, 2).threadId
    const items = checks(revision, 0).items ?? []
    await ui.finish(tests, {
      items: items.map((item) =>
        item.kind === "command" ? { ...item, command: "git rev-parse HEAD; bun test" } : item,
      ),
    })
    await ui.destroy(tests)
    expect(ui.panel().textContent).toContain("Commande réussie introuvable")
    expect(sim.server.turns).toHaveLength(3)
    await ui.press("Reprendre")
    const retry = callAt(sim, 3)
    expect(retry.threadId).not.toBe(tests)
    expect(sim.trees.head(retry.threadId)).toBe(revision)
    expect(retry.text).toContain("Vérifie la révision")
    await ui.finish(retry.threadId, { items })
    await ui.destroy(retry.threadId)
    const reviewer = callAt(sim, 4)
    expect(reviewer.text).toContain("toutes les modifications du ticket")
    await ui.finish(reviewer.threadId, "Rapport incomplet")
    await ui.destroy(reviewer.threadId)
    expect(ui.panel().textContent).toContain("Rapport de revue incomplet")
    await ui.press("Reprendre")
    const finalReview = callAt(sim, 5)
    expect(finalReview.text).toContain("toutes les modifications du ticket")
    expect(sim.trees.head(finalReview.threadId)).toBe(revision)
    await ui.finish(finalReview.threadId, review(revision, true))
    await ui.destroy(finalReview.threadId)
    expect(ui.panel().textContent).toContain("Terminé")
  } finally {
    await ui.close()
  }
})

test("a worker unable to commit explains the failure and cannot unlock tests", async () => {
  const { sim, ui, dev } = await developmentStage()
  try {
    const evidence = "Deux tests réussis. Commit impossible, écriture Git refusée."
    sim.trees.dirty(dev)
    await ui.finish(dev, JSON.stringify({ revision: null, evidence }))
    await ui.press("Actualiser")
    expect(ui.panel().textContent).toContain("Bloqué")
    expect(ui.panel().textContent).toContain(evidence)
    expect(sim.trees.active()[0]?.id).toBe(dev)
    expect(sim.server.turns).toHaveLength(2)
  } finally {
    await ui.close()
  }
})
