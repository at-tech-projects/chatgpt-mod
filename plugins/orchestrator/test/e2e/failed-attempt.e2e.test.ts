import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { checks, development, review, specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click } = await import("../fixture.ts")
const { within, fireEvent } = await import("@testing-library/react")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const rejected = "J’ai ajouté les fichiers devis.js et devis.test.js."
const kept = "Modifications sans commit de la tentative 1 conservées"

// A guarded run whose first developer leaves untracked files and an unreadable report.
const failedAttempt = async (ignored = false) => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    await ui.create("Calculer le devis")
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    await ui.press("Lancer")
    await ui.finish(callAt(sim, 0).threadId, specification("Calculer le devis."))
    await ui.press("Valider")
    const dev = callAt(sim, 1).threadId
    sim.trees.dirty(dev)
    if (ignored) sim.trees.ignoredFiles(dev)
    await ui.finish(dev, rejected)
    expect(ui.panel().textContent).toContain("Diff ou révision manquante")
    return { sim, ui, dev }
  } catch (error) {
    await ui.close()
    throw error
  }
}

type Run = Awaited<ReturnType<typeof failedAttempt>>

// The next attempt receives the saved changes, commits and the cycle continues to the end.
const completeFrom = async ({ sim, ui, dev }: Run, index: number) => {
  const saved = sim.trees.shelves.find((item) => item.agentId === dev)?.saved
  if (!saved) throw new Error("Missing saved changes")
  const next = callAt(sim, index)
  expect(next.threadId).not.toBe(dev)
  expect(next.text).toContain(
    "git diff --binary " + saved.base + " " + saved.revision + " | git apply",
  )
  expect(next.text).toContain(saved.ref)
  expect(sim.trees.head(next.threadId)).toBe(saved.base)
  const sha = "d".repeat(40)
  sim.trees.commit(next.threadId, sha)
  await ui.finish(next.threadId, development(sha))
  expect(ui.panel().textContent).not.toContain(kept)
  await ui.finish(callAt(sim, index + 1).threadId, { items: checks(sha, 0).items ?? [] })
  await ui.finish(callAt(sim, index + 2).threadId, review(sha, true))
  expect(ui.panel().textContent).toContain("Terminé")
  expect(sim.trees.active()).toEqual([])
}

test("a rejected report saves the untracked files and a requested correction continues the cycle", async () => {
  const run = await failedAttempt()
  const { sim, ui, dev } = run
  try {
    const saved = sim.trees.shelves.filter((item) => item.saved !== null)
    expect(saved.map(({ agentId, saved: changes }) => [agentId, changes?.total])).toEqual([
      [dev, 1],
    ])
    expect(sim.trees.released).toContain(dev)
    expect(sim.trees.active()).toEqual([])
    expect(ui.panel().textContent).toContain(kept)
    await ui.press("Demander une correction")
    const dialog = within(within(document.body).getByRole("dialog"))
    fireEvent.change(dialog.getByLabelText("Correction demandée"), {
      target: { value: "Rendre le rapport JSON." },
    })
    await click(dialog.getByRole("button", { name: "Envoyer" }))
    expect(callAt(sim, 2).text).toContain("Rendre le rapport JSON.")
    await completeFrom(run, 2)
  } finally {
    await ui.close()
  }
})

test("Reprendre starts the next development attempt from the saved changes", async () => {
  const run = await failedAttempt()
  try {
    expect(run.sim.server.turns).toHaveLength(2)
    await run.ui.press("Reprendre")
    expect(callAt(run.sim, 2).text).toContain("rendre un rapport conforme")
    await completeFrom(run, 2)
  } finally {
    await run.ui.close()
  }
})

test("ignored files keep the copy and the message says how to unblock it", async () => {
  const run = await failedAttempt(true)
  const { sim, ui, dev } = run
  try {
    expect(ui.panel().textContent).toContain("fichiers ignorés par Git")
    expect(ui.panel().textContent).toContain("choisissez Reprendre")
    expect(sim.trees.active().map(({ id }) => id)).toEqual([dev])
    expect(sim.trees.shelves.some(({ saved }) => saved !== null)).toBe(false)
    await ui.press("Reprendre")
    expect(ui.panel().textContent).toContain("fichiers ignorés par Git")
    expect(sim.server.turns).toHaveLength(2)
    // The person moves the ignored files away. Reprendre then saves the rest and frees the copy.
    sim.trees.ignoredFiles(dev, false)
    await ui.press("Reprendre")
    expect(ui.panel().textContent).toContain(kept)
    expect(sim.trees.active()).toEqual([])
    await ui.press("Reprendre")
    await completeFrom(run, 2)
  } finally {
    await ui.close()
  }
})

test("an answer to a developer question reaches the same agent with its saved changes", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    await ui.create("Calculer le devis")
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    await ui.press("Lancer")
    await ui.finish(callAt(sim, 0).threadId, specification("Calculer le devis."))
    await ui.press("Valider")
    const dev = callAt(sim, 1).threadId
    sim.trees.dirty(dev)
    const question = "Ticket incomplet. Faut-il arrondir au centime supérieur ?"
    await ui.finish(dev, question)
    expect(ui.panel().textContent).toContain(question)
    fireEvent.change(within(ui.panel()).getByLabelText("Réponse"), { target: { value: "Oui." } })
    await click(within(ui.panel()).getByRole("button", { name: "Répondre" }))
    const saved = sim.trees.shelves.find((item) => item.saved !== null)?.saved
    if (!saved) throw new Error("Missing saved changes")
    const answer = callAt(sim, 2)
    expect(answer.threadId).toBe(dev)
    expect(answer.text).toContain("Oui.")
    expect(answer.text).toContain(saved.revision + " | git apply")
    expect(sim.trees.active().map(({ id, dirty }) => [id, dirty])).toEqual([[dev, false]])
  } finally {
    await ui.close()
  }
})
