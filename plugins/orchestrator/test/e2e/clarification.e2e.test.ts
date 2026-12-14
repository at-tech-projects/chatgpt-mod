import { afterAll, afterEach, test, expect, setDefaultTimeout } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { checks, development, review } from "../turns.ts"

GlobalRegistrator.register()
// Each scenario drives the whole UI. Under the load of bun run check, the first one
// can exceed 5 s, and a timed-out body keeps running into the next scenario.
setDefaultTimeout(20_000)
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, fireEvent } = await import("@testing-library/react")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const begin = async (policy?: string, parallel = false) => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    if (policy !== undefined || parallel) {
      const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
      if (policy !== undefined) {
        await click(settings.getByRole("combobox", { name: "Approbation des spécifications" }))
        await click(within(document.body).getByRole("option", { name: policy }))
      }
      if (parallel) await click(settings.getByRole("radio", { name: "2 spécialistes" }))
      await click(settings.getByRole("button", { name: "Enregistrer" }))
    }
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    await ui.create("Brouillons")
    await ui.press("Lancer")
    const parent = ui.core.conversation.get().chatId
    if (parent === null) throw new Error("Missing session")
    return { sim, ui, parent }
  } catch (error) {
    await ui.close()
    throw error
  }
}
const spec = JSON.stringify({
  objective: "Reprendre la rédaction",
  scope: "Un brouillon par chat",
  criteria: ["Le texte revient après redémarrage"],
  tasks: ["Isoler et restaurer le texte"],
  risks: [],
  openQuestions: [],
})
const question = "Ticket incomplet. Faut-il restaurer le texte après redémarrage ?"
const button = (node: HTMLElement, name: string) => within(node).getByRole("button", { name })
const respond = async (node: HTMLElement, body: string, discuss = false) => {
  fireEvent.change(within(node).getByLabelText(discuss ? "Message à l’agent" : "Réponse"), {
    target: { value: body },
  })
  await click(button(node, discuss ? "Envoyer" : "Répondre"))
}
const readAndConfirm = async (panel: HTMLElement) => {
  await click(button(panel, "Relire la spécification"))
  const dialog = within(document.body).getByRole("dialog")
  expect(dialog.textContent).toContain("Reprendre la rédaction")
  await click(button(dialog, "Valider"))
}

test("a question cannot be approved, discussion and the resumed mission use only the assigned child", async () => {
  const { sim, ui, parent } = await begin()
  try {
    const child = callAt(sim, 0).threadId
    const draft = ui.core.composer.draft.get()
    await ui.finish(child, question)
    expect(ui.panel().textContent).toContain(question)
    const reminder = await ui.core.composer.submit("À moi ?", parent)
    expect(reminder).toContain("réponse attendue")
    expect(reminder).not.toContain(question)
    expect(ui.panel().textContent).not.toContain("Valider")
    expect(sim.server.turns).toHaveLength(1)
    sim.server.unload(child)
    await ui.press("Je veux en discuter")
    const agent = required(ui.core.tabs.tab("orchestrator/agent"))
    await respond(agent, "Quelle solution préfères-tu ?", true)
    expect(callAt(sim, 1)).toMatchObject({ threadId: child, readOnly: true })
    await ui.finish(child, "Le stockage local.")
    expect(agent.textContent).toContain("Le stockage local.")
    await respond(agent, "Et la durée ?", true)
    await ui.finish(child, "Sept jours.")
    expect(agent.textContent).toContain("Sept jours.")
    sim.server.unload(child)
    await respond(agent, "Sept jours en local")
    expect(agent.textContent).toContain("Réponse enregistrée")
    expect(agent.textContent).toContain("Sept jours en local")
    expect(callAt(sim, 3).threadId).toBe(child)
    expect(callAt(sim, 3).text).toContain("Sept jours en local")
    expect(ui.core.composer.draft.get()).toBe(draft)
    expect(sim.server.thread(parent).turns).toHaveLength(1)
    await ui.finish(child, spec)
    await click(button(agent, "Retour à l’orchestration"))
    await readAndConfirm(ui.panel())
    expect(callAt(sim, 4).text).toContain("Sept jours en local")
    expect(callAt(sim, 4).text).not.toContain("Quelle solution préfères-tu")
    const dev = callAt(sim, 4).threadId
    sim.trees.commit(dev, "abcdef1")
    await ui.finish(dev, development("abcdef1"))
    await ui.finish(callAt(sim, 5).threadId, { items: checks("abcdef1", 0).items ?? [] })
    await ui.finish(callAt(sim, 6).threadId, review("abcdef1", true))
    expect(ui.panel().textContent).toContain("Terminé")
    expect(sim.trees.active()).toHaveLength(0)
  } finally {
    await ui.close()
  }
})

const inSequence = (items: number[], apply: (index: number) => Promise<void>) =>
  items.reduce(async (previous, index) => {
    await previous
    await apply(index)
  }, Promise.resolve())
const automatic = "Automatique sous conditions"
test.each(["Manuelle", automatic])("%s respects the selected review path", async (policy) => {
  const { sim, ui } = await begin(policy)
  try {
    await ui.finish(callAt(sim, 0).threadId, spec)
    if (policy === "Manuelle") {
      expect(sim.server.turns).toHaveLength(1)
      await click(button(ui.panel(), "Valider"))
    }
    expect(sim.server.turns).toHaveLength(2)
    expect(callAt(sim, 1).text).toContain("Reprendre la rédaction")
  } finally {
    await ui.close()
  }
})

test("open questions stop automatic approval even after reload and repeated answers do not exhaust corrections", async () => {
  const { sim, ui, parent } = await begin(automatic)
  let current = ui
  try {
    const child = callAt(sim, 0).threadId
    await ui.finish(child, spec.replace('"openQuestions":[]', '"openQuestions":["Durée ?"]'))
    await ui.close()
    current = await open(sim, parent)
    expect(current.panel().textContent).toContain("Durée ?")
    await inSequence([1, 2, 3, 4, 5], async (i) => {
      await respond(current.panel(), "Durée retenue " + String(i))
      expect(callAt(sim, i).threadId).toBe(child)
      await current.finish(child, i < 5 ? question : spec)
    })
    expect(sim.server.turns).toHaveLength(6)
    await current.press("Relire la spécification")
    await click(button(within(document.body).getByRole("dialog"), "Demander une correction"))
    const dialog = within(document.body).getByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText("Correction demandée"), {
      target: { value: "Ajuster le critère" },
    })
    await click(button(dialog, "Envoyer"))
    expect(callAt(sim, 6).text).toContain("Ajuster le critère")
    await current.finish(callAt(sim, 6).threadId, spec)
    await readAndConfirm(current.panel())
    expect(sim.server.turns).toHaveLength(8)
  } finally {
    await current.close()
  }
})

test("a specialist's unanswered question blocks synthesis while the sibling completes", async () => {
  const { sim, ui } = await begin(automatic, true)
  try {
    const child = callAt(sim, 0).threadId
    await ui.finish(child, JSON.stringify({ status: "needs_input", question: "Quel périmètre ?" }))
    await ui.finish(callAt(sim, 1).threadId, "Vérifier la reprise")
    expect(sim.server.turns).toHaveLength(2)
    await respond(ui.panel(), "Local uniquement")
    expect(callAt(sim, 2).threadId).toBe(child)
    await ui.finish(child, "Sur cet appareil seulement.")
    expect(callAt(sim, 3).text).toContain("Local uniquement")
    await ui.finish(callAt(sim, 3).threadId, spec)
    expect(sim.server.turns).toHaveLength(4)
    await readAndConfirm(ui.panel())
    expect(sim.server.turns).toHaveLength(5)
  } finally {
    await ui.close()
  }
})

test("developer, tester and reviewer clarify on their own lease without contaminating one another", async () => {
  const { sim, ui } = await begin(automatic)
  try {
    await ui.finish(callAt(sim, 0).threadId, spec)
    await inSequence([1, 3, 5], async (index) => {
      const agent = callAt(sim, index).threadId
      await ui.finish(
        agent,
        JSON.stringify({ status: "needs_input", question: "Machine locale ?" }),
      )
      expect(ui.panel().textContent).toContain("Machine locale ?")
      await respond(ui.panel(), "Oui, localement")
      expect(callAt(sim, index + 1).threadId).toBe(agent)
      expect(callAt(sim, index + 1).text).toContain("Oui, localement")
      if (index === 1) {
        sim.trees.commit(agent, "abcdef2")
        await ui.finish(agent, development("abcdef2"))
      } else if (index === 3) await ui.finish(agent, { items: checks("abcdef2", 0).items ?? [] })
      else await ui.finish(agent, review("abcdef2", true))
    })
    expect(ui.panel().textContent).toContain("Terminé")
    expect(sim.trees.active()).toHaveLength(0)
  } finally {
    await ui.close()
  }
})

test.each([
  '{"objective":"Titre seul"}',
  "Un titre sans critères",
  JSON.stringify({ status: "blocked", reason: "Dépôt incomplet" }),
])("reject non-deliverable %s", async (reply) => {
  const { sim, ui } = await begin(automatic)
  try {
    await ui.finish(callAt(sim, 0).threadId, reply)
    expect(sim.server.turns).toHaveLength(1)
    expect(ui.panel().textContent).toContain("Bloqué")
    expect(ui.panel().textContent).not.toContain("Valider")
  } finally {
    await ui.close()
  }
})

test("another window cannot answer twice or submit an old clarification", async () => {
  const { ui, sim, parent } = await begin()
  try {
    const child = callAt(sim, 0).threadId
    await ui.finish(child, question)
    const other = await open(sim, parent)
    try {
      await respond(ui.panel(), "Sept jours")
      await respond(other.panel(), "Huit jours")
      expect(sim.server.turns).toHaveLength(2)
      expect(other.panel().textContent).toContain("Actualisez")
      expect(callAt(sim, 1).text).not.toContain("Huit jours")
    } finally {
      await other.close()
    }
  } finally {
    await ui.close()
  }
})

test("an explicit exploration runs read-only before any ticket and its result is optional", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await open(sim)
  try {
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    await ui.press("Affiner un besoin")
    const form = within(within(document.body).getByRole("dialog"))
    await click(await form.findByText("Explorer le projet avec un agent"))
    fireEvent.change(form.getByLabelText("Question sur le projet"), {
      target: { value: "Où sont conservés les brouillons ?" },
    })
    expect(sim.server.turns).toHaveLength(0)
    await click(form.getByRole("button", { name: "Explorer en lecture seule" }))
    const call = callAt(sim, 0)
    expect(call.readOnly).toBe(true)
    expect(call.text).toContain("Où sont conservés")
    expect(() => {
      sim.trees.dirty(call.threadId, true)
    }).toThrow()
    await ui.finish(call.threadId, "Le texte reste en mémoire.")
    expect(sim.trees.active()).toHaveLength(0)
    expect(form.getByLabelText("Décisions retenues")).toHaveProperty("value", "")
    await click(form.getByRole("button", { name: "Insérer le constat dans la fiche" }))
    expect(form.getByLabelText("Décisions retenues")).toHaveProperty(
      "value",
      "Où sont conservés les brouillons ?\n\nLe texte reste en mémoire.",
    )
    expect(sim.server.turns).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

test("declining a scope change restarts the original mission, never the proposed extension", async () => {
  const { ui, sim } = await begin()
  try {
    const child = callAt(sim, 0).threadId
    await ui.finish(
      child,
      JSON.stringify({ status: "scope_change", question: "Étendre aux autres appareils ?" }),
    )
    expect(ui.panel().textContent).not.toContain("Valider")
    await ui.press("Conserver le périmètre actuel")
    expect(callAt(sim, 1).threadId).toBe(child)
    expect(callAt(sim, 1).text).toContain("Poursuivre la mission sans cette extension.")
  } finally {
    await ui.close()
  }
})

test("ticket overrides in a batch remain scoped to one ticket and asking does not consume the shared slot", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    const reduce = () =>
      click(settings.getByRole("button", { name: "Réduire le nombre de tâches" }))
    await reduce()
    await reduce()
    await click(settings.getByRole("button", { name: "Enregistrer" }))
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    await ui.create("Alpha")
    await ui.create("Beta")
    await click(within(ui.panel()).getByRole("combobox", { name: "Approbation de ce ticket" }))
    await click(within(document.body).getByRole("option", { name: automatic }))
    const form = await ui.add("Préparer un lot")
    for (const box of form.getAllByRole("checkbox")) fireEvent.click(box)
    await click(form.getByRole("button", { name: "Lancer 2 tickets" }))
    expect(sim.server.turns).toHaveLength(1)
    const first = callAt(sim, 0)
    const second = () => {
      const next = callAt(sim, 1)
      expect(next.threadId).not.toBe(first.threadId)
      return next
    }
    await ui.finish(first.threadId, question)
    const other = second()
    expect(ui.panel().textContent).toContain(question)
    await ui.finish(other.threadId, spec)
    expect(sim.server.turns.length).toBe(other.text.includes("Beta") ? 3 : 2)
    if (other.text.includes("Beta")) expect(callAt(sim, 2).text).toContain("Beta")
  } finally {
    await ui.close()
  }
})

test("the refinement can restore the working context in a draft without sending or losing earlier text", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true })
  const ui = await open(sim)
  try {
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    ui.core.composer.draft.set("Avant la reprise")
    await ui.press("Affiner un besoin")
    const form = within(within(document.body).getByRole("dialog"))
    fireEvent.change(await form.findByLabelText("Besoin"), {
      target: { value: "Récupérer le texte" },
    })
    fireEvent.change(form.getByLabelText("Décisions retenues"), {
      target: { value: "Sept jours." },
    })
    await click(form.getByRole("button", { name: "Insérer la synthèse dans le brouillon du chat" }))
    const text = ui.core.composer.draft.get()
    expect(text).toContain("Avant la reprise")
    expect(text).toContain("Sept jours.")
    expect(sim.server.turns).toHaveLength(0)
  } finally {
    await ui.close()
  }
})

test("stopping after a private discussion archives the last exchange and releases the correct worktree", async () => {
  const { ui, sim } = await begin()
  try {
    const child = callAt(sim, 0).threadId
    await ui.finish(child, question)
    await ui.press("Je veux en discuter")
    const agent = required(ui.core.tabs.tab("orchestrator/agent"))
    await respond(agent, "Quelles options ?", true)
    await ui.finish(child, "Toutes les options.")
    await click(button(agent, "Retour à l’orchestration"))
    await ui.press("Arrêter")
    await click(button(within(document.body).getByRole("dialog"), "Confirmer l’arrêt"))
    expect(ui.panel().textContent).toContain("Arrêté")
    expect(sim.trees.active()).toHaveLength(0)
    expect(sim.server.turns).toHaveLength(2)
  } finally {
    await ui.close()
  }
})
