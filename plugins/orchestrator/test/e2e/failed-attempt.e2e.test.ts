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
const quote = "export const devis = (jours) => jours * 40\n"
const spec = "export const ok = true\n"
const files = { "devis.js": quote, "devis.test.js": spec }
const root = "0".repeat(40)
type Sim = ReturnType<typeof createCodexSimulator>

// A guarded run whose first developer leaves two files and an unreadable report.
const started = async (prepare?: (sim: Sim) => void) => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  prepare?.(sim)
  const ui = await open(sim)
  try {
    await ui.create("Calculer le devis")
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    await ui.press("Lancer")
    await ui.finish(callAt(sim, 0).threadId, specification("Calculer le devis."))
    await ui.press("Valider")
    const dev = callAt(sim, 1).threadId
    return { sim, ui, dev }
  } catch (error) {
    await ui.close()
    throw error
  }
}
type Run = Awaited<ReturnType<typeof started>>

const failWith = async (
  { sim, ui, dev }: Run,
  turn: Parameters<Run["ui"]["finish"]>[1] = rejected,
) => {
  sim.trees.write(dev, "devis.js", quote)
  sim.trees.write(dev, "devis.test.js", spec)
  await ui.finish(dev, turn)
}

const dialog = () => within(within(document.body).getByRole("dialog"))
const choose = async (label: string) => {
  await click(dialog().getByRole("button", { name: label }))
  await click(dialog().getByRole("button", { name: "Envoyer" }))
}
const keyOf = (sim: Sim, agentId: string) =>
  sim.trees.acquisitions.find((item) => item.agentId === agentId)?.key ?? ""

// The next developer returns HEAD, then tests and a review on the whole ticket range finish it.
const finishFrom = async ({ sim, ui }: Run, index: number) => {
  const next = callAt(sim, index)
  const head = sim.trees.head(next.threadId)
  await ui.finish(next.threadId, development(head))
  await ui.finish(callAt(sim, index + 1).threadId, { items: checks(head, 0).items ?? [] })
  const reviewer = callAt(sim, index + 2)
  expect(reviewer.text).toContain("git diff " + root + " " + head)
  await ui.finish(reviewer.threadId, review(head, true))
  expect(ui.panel().textContent).toContain("Terminé")
  expect(sim.trees.active()).toEqual([])
}

test("Reprendre brings the saved files into the next copy before its first turn", async () => {
  const run = await started()
  const { sim, ui, dev } = run
  try {
    await failWith(run)
    expect(ui.panel().textContent).toContain("Diff ou révision manquante")
    expect(ui.panel().textContent).toContain("La tentative 1 a laissé 2 fichiers sans commit")
    expect(sim.trees.released).toContain(dev)
    await ui.press("Reprendre")
    const proposed = dialog().getByRole("button", { name: "Reprendre les modifications" })
    expect(proposed.getAttribute("aria-pressed")).toBe("true")
    await click(dialog().getByRole("button", { name: "Envoyer" }))
    const next = callAt(sim, 2)
    expect(next.threadId).not.toBe(dev)
    // The new agent has not acted yet. Its copy already holds the files.
    expect(sim.trees.files(next.threadId)).toEqual(files)
    expect(next.text).toContain(
      "Ta copie contient déjà le travail laissé sans commit par la tentative 1",
    )
    expect(next.text).toContain("rends la révision HEAD actuelle")
    expect(next.text).not.toContain("git apply")
    expect(ui.panel().textContent).toContain("Reprise de la tentative 1 par la tentative 2")
    await finishFrom(run, 2)
  } finally {
    await ui.close()
  }
})

test("Repartir sans keeps the branch unchanged and tells the agent not to reapply the work", async () => {
  const run = await started()
  const { sim, ui } = run
  try {
    await failWith(run)
    await ui.press("Demander une correction")
    fireEvent.change(dialog().getByLabelText("Correction demandée"), {
      target: { value: "Rendre le rapport JSON." },
    })
    await choose("Repartir sans")
    const next = callAt(sim, 2)
    expect(sim.trees.files(next.threadId)).toEqual({})
    expect(sim.trees.head(next.threadId)).toBe(root)
    expect(next.text).toContain("Rendre le rapport JSON.")
    expect(next.text).toContain(
      "Ne les cherche pas dans les références Git et ne les réapplique pas",
    )
    expect(ui.panel().textContent).toContain("Modifications de la tentative 1 écartées")
  } finally {
    await ui.close()
  }
})

test("a conflict announced before the relaunch leaves the reconciliation to the agent", async () => {
  const run = await started()
  const { sim, ui, dev } = run
  try {
    await failWith(run)
    sim.trees.divergeBranch(keyOf(sim, dev), ["devis.js"])
    await ui.press("Reprendre")
    await dialog().findByText("Ces modifications sont en conflit avec la branche du ticket.")
    const restore = dialog().getByRole("button", { name: "Reprendre les modifications" })
    expect(restore.hasAttribute("disabled")).toBe(true)
    await choose("Confier la réconciliation à l’agent")
    const next = callAt(sim, 2)
    expect(next.text).toContain("| git apply")
    expect(next.text).toContain("cmd /c")
    expect(next.text).toContain("N’utilise ni --reject ni --3way")
    expect(sim.trees.files(next.threadId)["devis.js"]).toBe("diverged devis.js\n")
  } finally {
    await ui.close()
  }
})

test("three failed attempts chain their saves and the third agent finds all the work", async () => {
  const run = await started()
  const { sim, ui } = run
  try {
    await failWith(run)
    await ui.press("Reprendre")
    await click(dialog().getByRole("button", { name: "Envoyer" }))
    const second = callAt(sim, 2).threadId
    sim.trees.write(second, "tarif.js", "export const tarif = 40\n")
    await ui.finish(second, "J’ai ajouté le tarif.")
    expect(ui.panel().textContent).toContain("La tentative 2 a laissé")
    await ui.press("Reprendre")
    await click(dialog().getByRole("button", { name: "Envoyer" }))
    const third = callAt(sim, 3).threadId
    expect(sim.trees.files(third)).toEqual({ ...files, "tarif.js": "export const tarif = 40\n" })
    const saved = sim.trees.shelves.flatMap(({ saved: item }) => (item ? [item] : []))
    expect(saved).toHaveLength(2)
    expect(saved[1]?.base).toBe(saved[0]?.revision)
    await finishFrom(run, 3)
  } finally {
    await ui.close()
  }
})

test("an answer reaches the same agent with its files in place after a checkpoint", async () => {
  const run = await started()
  const { sim, ui, dev } = run
  try {
    sim.trees.write(dev, "devis.js", quote)
    const question = "Ticket incomplet. Faut-il arrondir au centime supérieur ?"
    await ui.finish(dev, question)
    expect(ui.panel().textContent).toContain(question)
    fireEvent.change(within(ui.panel()).getByLabelText("Réponse"), { target: { value: "Oui." } })
    await click(within(ui.panel()).getByRole("button", { name: "Répondre" }))
    const answer = callAt(sim, 2)
    expect(answer.threadId).toBe(dev)
    expect(answer.text).toContain("Oui.")
    expect(answer.text).toContain("Tes fichiers sont toujours là")
    expect(answer.text).not.toContain("git apply")
    expect(sim.trees.files(dev)).toEqual({ "devis.js": quote })
    expect(sim.trees.checkpoints.map(({ agentId }) => agentId)).toEqual([dev])
    expect(sim.trees.active().map(({ id, dirty }) => [id, dirty])).toEqual([[dev, false]])
  } finally {
    await ui.close()
  }
})

test("an older host hands a command safe on Windows to the next agent", async () => {
  const run = await started((sim) => {
    sim.trees.capabilities({
      restore: false,
      checkpoint: false,
      "saved-changes": false,
      "park-ignored": false,
    })
  })
  const { sim, ui } = run
  try {
    await failWith(run)
    const saved = sim.trees.shelves.find((item) => item.saved !== null)?.saved
    if (!saved) throw new Error("Missing saved changes")
    await ui.press("Reprendre")
    await click(dialog().getByRole("button", { name: "Envoyer" }))
    const next = callAt(sim, 2)
    expect(sim.trees.files(next.threadId)).toEqual({})
    expect(next.text).toContain(
      "git diff --binary " + saved.base + " " + saved.revision + " | git apply",
    )
    expect(next.text).toContain('cmd /c "git diff --binary')
    expect(ui.panel().textContent).toContain("confiées à l’agent")
  } finally {
    await ui.close()
  }
})

test("a lost reply is recovered from the saves of the key and a single Reprendre relaunches", async () => {
  const run = await started()
  const { sim, ui, dev } = run
  try {
    sim.trees.loseNextReply("Shelve")
    await failWith(run)
    expect(ui.panel().textContent).toContain("Mise de côté non confirmée")
    expect(ui.panel().textContent).toContain("La tentative 1 a laissé 2 fichiers sans commit")
    expect(sim.trees.active().map(({ id }) => id)).toEqual([dev])
    await ui.press("Reprendre")
    await click(dialog().getByRole("button", { name: "Envoyer" }))
    const next = callAt(sim, 2)
    expect(sim.trees.released).toContain(dev)
    expect(sim.trees.files(next.threadId)).toEqual(files)
  } finally {
    await ui.close()
  }
})

test("an interrupted agent requires an explicit choice before any relaunch", async () => {
  const run = await started()
  const { sim, ui } = run
  try {
    await failWith(run, { status: "interrupted", items: [] })
    await ui.press("Reprendre")
    expect(dialog().getByRole("note").textContent).toContain("L’agent a été interrompu")
    const send = dialog().getByRole("button", { name: "Envoyer" })
    expect(send.hasAttribute("disabled")).toBe(true)
    expect(sim.server.turns).toHaveLength(2)
    await choose("Reprendre les modifications")
    expect(sim.trees.files(callAt(sim, 2).threadId)).toEqual(files)
  } finally {
    await ui.close()
  }
})

test("restored files deleted by the next agent are reported with its proof", async () => {
  const run = await started()
  const { sim, ui } = run
  try {
    await failWith(run)
    await ui.press("Reprendre")
    await click(dialog().getByRole("button", { name: "Envoyer" }))
    const next = callAt(sim, 2).threadId
    sim.trees.remove(next, "devis.test.js")
    const sha = "d".repeat(40)
    sim.trees.commit(next, sha)
    await ui.finish(next, development(sha))
    expect(ui.panel().textContent).toContain("1 fichier repris puis supprimés")
  } finally {
    await ui.close()
  }
})

test("ignored files are moved beside the copy and listed, then the next attempt starts", async () => {
  const run = await started()
  const { sim, ui, dev } = run
  try {
    sim.trees.ignoredFiles(dev)
    await failWith(run)
    expect(sim.trees.parked.map(({ agentId }) => agentId)).toEqual([dev])
    expect(ui.panel().textContent).toContain("Fichiers ignorés de la tentative 1 déplacés dans")
    expect(sim.trees.released).toContain(dev)
  } finally {
    await ui.close()
  }
})

test("a developer turn failed by the provider still saves, archives and restores its files", async () => {
  const run = await started()
  const { sim, ui, dev } = run
  try {
    await failWith(run, { status: "failed", items: [] })
    const text = ui.panel().textContent
    expect(text).toContain("La tentative 1 a laissé 2 fichiers sans commit")
    // The card explains the failure. The status and the turn stay in the technical details.
    expect(text).toContain("Le tour a échoué chez le fournisseur du modèle.")
    expect(text).not.toMatch(/failed/u)
    await ui.press("Détails techniques")
    expect(dialog().getByText("failed · turn-2")).toBeDefined()
    fireEvent.keyDown(within(document.body).getByRole("dialog"), { key: "Escape" })
    expect(text).not.toContain("Worktree · Conflict")
    expect(text).not.toContain("Archivage de l’agent non confirmé")
    expect(sim.trees.released).toContain(dev)
    await ui.press("Reprendre")
    await click(dialog().getByRole("button", { name: "Envoyer" }))
    expect(sim.trees.files(callAt(sim, 2).threadId)).toEqual(files)
    await finishFrom(run, 2)
  } finally {
    await ui.close()
  }
})
