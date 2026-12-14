import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { checks, development, review, specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator, fakeTrackers } = await import("@chatgpt-mod/sdk/testing")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
const { Anchors, openTracker, Trackers, PluginContext } = await import("@chatgpt-mod/sdk")
const { within, fireEvent } = await import("@testing-library/react")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const inOrder = <T>(items: readonly T[], perform: (item: T) => Promise<unknown>) =>
  items.reduce(async (previous, item) => {
    await previous
    await perform(item)
  }, Promise.resolve())

const fromOtherWindow = (trackers: ReturnType<typeof fakeTrackers>) =>
  Effect.runSync(
    openTracker("project", { kind: "sqlite" }).pipe(
      Effect.provideService(Trackers, trackers),
      Effect.provideService(PluginContext, {
        id: "orchestrator",
        name: "Orchestrator",
        publish: () => Effect.void,
      }),
    ),
  )

const start = async (count: number, subjects = ["Alpha"]) => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    await click(settings.getByRole("radio", { name: String(count) + " spécialistes" }))
    await click(settings.getByRole("button", { name: "Réduire le nombre de tâches" }))
    await click(settings.getByRole("button", { name: "Enregistrer" }))
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await click(within(ui.panel()).getByRole("radio", { name: "24 agents" }))
    await ui.press("Créer la session encadrée")
    await inOrder(subjects, (title) => ui.create(title))
    if (subjects.length === 1) await ui.press("Lancer")
    else {
      const form = await ui.add("Préparer un lot")
      for (const box of form.getAllByRole("checkbox")) fireEvent.click(box)
      await click(form.getByRole("button", { name: "Lancer 2 tickets" }))
    }
    const parent = ui.core.conversation.get().chatId
    if (parent === null || parent === "" || parent === "chat")
      throw new Error("Missing guarded parent")
    expect(sim.server.threadCapacity(parent)).toBe(24)
    return { sim, ui, parent }
  } catch (error) {
    await ui.close()
    throw error
  }
}

const send = async (label: string, value: string) => {
  const dialog = within(within(document.body).getByRole("dialog"))
  fireEvent.change(dialog.getByLabelText(label), { target: { value } })
  await click(dialog.getByRole("button", { name: "Envoyer" }))
}

// Replaying ten agents and remounting both boards can exceed five seconds under parallel CI load.
test("two tickets with four specialists share two slots, retain scope after restart and synthesize independently", async () => {
  const { sim, ui, parent } = await start(4, ["Alpha", "Beta"])
  let current = ui
  const subject = (i: number) => (callAt(sim, i).text.includes("Alpha") ? "Alpha" : "Beta")
  try {
    expect(sim.server.turns).toHaveLength(2)
    expect(subject(0)).not.toBe(subject(1))
    expect(new Set(sim.trees.active().map((t) => t.branch)).size).toBe(2)
    const late = await ui.finish(callAt(sim, 1).threadId, subject(1) + "-1")
    expect(subject(2)).toBe(subject(1))
    await ui.emit(late)
    expect(sim.server.turns).toHaveLength(3)
    await ui.close()
    current = await open(sim, parent)
    expect(sim.server.turns).toHaveLength(3)
    await inOrder([0, 2, 3, 4, 5, 6, 7], async (i) => {
      const call = callAt(sim, i)
      expect(call.readOnly).toBe(true)
      expect(sim.server.thread(call.threadId).parentThreadId).toBe(parent)
      expect(sim.trees.active().length).toBeLessThanOrEqual(2)
      await current.finish(call.threadId, subject(i) + "-" + String(i))
    })
    expect(sim.server.turns).toHaveLength(10)
    await inOrder([9, 8], async (i) => {
      const synthesis = callAt(sim, i)
      expect(synthesis.readOnly).toBe(true)
      expect(synthesis.text).toContain("spécification unique")
      for (let j = 0; j < 8; j++) {
        const input = subject(j) + "-" + String(j)
        expect(synthesis.text.includes(input)).toBe(subject(i) === subject(j))
      }
      await current.finish(synthesis.threadId, specification("Synthèse " + subject(i)))
    })
    expect(sim.server.turns).toHaveLength(10)
    expect(sim.trees.active()).toEqual([])
    expect(sim.trees.released).toHaveLength(10)
    expect(current.core.composer.draft.get()).toBe("Brouillon intact")
    expect(current.panel().textContent).toContain("Spécification à valider")
  } finally {
    await current.close()
  }
}, 20_000)

test("a project source cannot hide active assignments and can be changed after they stop", async () => {
  const { ui, sim } = await start(2)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    await click(settings.getByRole("combobox", { name: "Source des tickets" }))
    await click(within(document.body).getByRole("option", { name: /^Markdown/u }))
    const save = () => click(settings.getByRole("button", { name: "Enregistrer" }))
    await save()
    expect(settings.getByText(/Un suivi du projet est actif/u).textContent).toContain(
      "changer de source",
    )
    expect(ui.panel().textContent).toContain("Alpha")
    await ui.press("Arrêter")
    await click(within(document.body).getByRole("button", { name: "Confirmer l’arrêt" }))
    await ui.finish(callAt(sim, 0).threadId, { status: "interrupted", items: [] })
    await ui.finish(callAt(sim, 1).threadId, { status: "interrupted", items: [] })
    await save()
    expect(ui.panel().textContent).not.toContain("Alpha")
    expect(sim.trees.active()).toHaveLength(0)
  } finally {
    await ui.close()
  }
})

test("an offline restart collects a missed completion without starting or approving more work", async () => {
  let offline = false
  const trackers = fakeTrackers({ failure: () => (offline ? "Unavailable" : undefined) })
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true, trackers })
  let ui = await open(sim)
  try {
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    const parent = ui.core.conversation.get().chatId
    if (parent === null || parent === "") throw new Error("Missing parent")
    await ui.create("Catalogue différé")
    await ui.press("Lancer")
    const spec = callAt(sim, 0)
    await ui.close()
    sim.server.finish(spec.threadId, specification("Plan enregistré"))
    offline = true
    ui = await open(sim, parent)
    expect(ui.panel().textContent).toContain("Spécification à valider")
    expect(ui.find("Relire la spécification").hasAttribute("disabled")).toBe(true)
    expect(sim.trees.active()).toHaveLength(0)
    expect(sim.server.turns).toHaveLength(1)
    offline = false
    await ui.press(/Actualiser/u)
    await ui.press("Valider")
    expect(sim.server.turns).toHaveLength(2)
    expect(callAt(sim, 1).text).toContain("Plan enregistré")
  } finally {
    await ui.close()
  }
})

test("when the source goes offline during a restart the local journal still permits stopping the assigned agents", async () => {
  let offline = false
  const trackers = fakeTrackers({ failure: () => (offline ? "Unavailable" : undefined) })
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true, trackers })
  let ui = await open(sim)
  try {
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    const parent = ui.core.conversation.get().chatId
    if (parent === null || parent === "") throw new Error("Missing parent")
    await ui.create("Catalogue hors ligne")
    await ui.press("Lancer")
    const first = callAt(sim, 0)
    await ui.close()
    offline = true
    ui = await open(sim, parent)
    expect(ui.panel().textContent).toContain("Catalogue hors ligne")
    expect(ui.panel().textContent).toContain("Ticket indisponible")
    expect(within(ui.panel()).queryAllByRole("button", { name: "Modifier le ticket" }).length).toBe(
      0,
    )
    await ui.press("Arrêter")
    await click(within(document.body).getByRole("button", { name: "Confirmer l’arrêt" }))
    expect(sim.server.interrupts).toEqual([first.turnId])
    await ui.finish(first.threadId, { status: "interrupted", items: [] })
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.trees.active()).toHaveLength(0)
  } finally {
    await ui.close()
  }
})

test("steering only one specialist, replacing its proof and validating a single new synthesis", async () => {
  const { sim, ui } = await start(2)
  try {
    expect(sim.server.turns).toHaveLength(2)
    await ui.press("Voir l’agent · Validation")
    const tab = within(required(ui.core.tabs.tab("orchestrator/agent")))
    await click(tab.getByRole("button", { name: "Préciser à l’agent" }))
    await send("Précision", "Vérifier le hors-ligne")
    expect(sim.server.steering).toEqual([{ ...callAt(sim, 1), text: "Vérifier le hors-ligne" }])
    await click(tab.getByRole("button", { name: "Retour à l’orchestration" }))
    const stale = await ui.finish(callAt(sim, 1).threadId, "Critères initiaux")
    await ui.finish(callAt(sim, 0).threadId, "Périmètre stable")
    await ui.finish(callAt(sim, 2).threadId, specification("Synthèse initiale"))
    await ui.press("Redemander une contribution · Validation")
    await send("Correction demandée", "Préciser les pertes réseau")
    expect(callAt(sim, 3).text).toContain("Préciser les pertes réseau")
    await ui.emit(stale)
    expect(sim.server.turns).toHaveLength(4)
    expect(ui.panel().textContent).not.toContain("Valider")
    expect(ui.panel().textContent).not.toContain("Relire la spécification")
    await ui.finish(callAt(sim, 3).threadId, "Critères révisés")
    const second = callAt(sim, 4)
    expect(second.text).toContain("Critères révisés")
    expect(second.text).toContain("Périmètre stable")
    expect(second.text).not.toContain("Critères initiaux")
    await ui.finish(second.threadId, specification("Nouvelle synthèse"))
    await ui.press("Valider")
    const dev = callAt(sim, 5)
    expect(dev.readOnly).not.toBe(true)
    expect(dev.text).toContain("Nouvelle synthèse")
    expect(dev.text).not.toContain("Critères révisés")
    const sha = "a".repeat(40)
    sim.trees.commit(dev.threadId, sha)
    await ui.finish(dev.threadId, development(sha))
    await ui.finish(callAt(sim, 6).threadId, { items: checks(sha, 0).items ?? [] })
    await ui.finish(callAt(sim, 7).threadId, review(sha, true))
    expect(ui.panel().textContent).toContain("Terminé")
    expect(sim.trees.active()).toEqual([])
  } finally {
    await ui.close()
  }
})

test.each([false, true])(
  "pause prevents new work and stop reaches every specialist with lost first reply %s",
  async (lost) => {
    const { sim, ui } = await start(4)
    try {
      await ui.press("Pause")
      await ui.finish(callAt(sim, 1).threadId, "Résultat pendant la pause")
      expect(sim.server.turns).toHaveLength(2)
      await ui.press("Reprendre")
      expect(sim.server.turns).toHaveLength(3)
      if (lost) sim.server.loseNextReply("interruptTurn")
      await ui.press("Arrêter")
      await click(within(document.body).getByRole("button", { name: "Confirmer l’arrêt" }))
      const [a, b] = [callAt(sim, 0), callAt(sim, 2)]
      expect(sim.server.interrupts).toEqual([a.turnId, b.turnId])
      if (lost) expect(ui.panel().textContent).toContain("Tour non confirmé")
      await ui.finish(b.threadId, { status: "interrupted", items: [] })
      await ui.finish(a.threadId, { status: "interrupted", items: [] })
      expect(sim.server.turns).toHaveLength(3)
      expect(sim.server.interrupts).toHaveLength(2)
      expect(ui.panel().textContent).toContain("Arrêté")
      expect(sim.trees.active()).toEqual([])
    } finally {
      await ui.close()
    }
  },
)

test.each(["start", "approve"])(
  "an edit in another window blocks stale %s before the next agent starts",
  async (stage) => {
    const trackers = fakeTrackers()
    const sim = createCodexSimulator({
      allowGuardedSession: true,
      allowWorktrees: stage === "approve",
      requestWorktreeAccess: "Available",
      trackers,
    })
    const ui = await open(sim)
    try {
      await ui.create("Cadrage initial")
      await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
      await ui.press("Créer la session encadrée")
      if (stage === "approve") {
        await ui.press("Lancer")
        await ui.finish(callAt(sim, 0).threadId, specification("Synthèse ancienne"))
      }
      const client = fromOtherWindow(trackers)
      const [ticket] = (await Effect.runPromise(client.list())).tickets
      if (!ticket) throw new Error("Missing shared ticket")
      await Effect.runPromise(client.update({ ...ticket, body: "Contrat remplacé" }))
      await ui.press(stage === "approve" ? "Valider" : "Lancer")
      expect(sim.trees.accessRequests).toEqual([])
      expect(ui.panel().textContent).toContain("Ce ticket a changé")
      expect(sim.server.turns).toHaveLength(stage === "approve" ? 1 : 0)
      expect(sim.trees.active()).toHaveLength(0)
    } finally {
      await ui.close()
    }
  },
)

test("a ticket on a later page survives a restart and closure blocks the next automatic stage", async () => {
  const trackers = fakeTrackers({ pageSize: 1 })
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true, trackers })
  let ui = await open(sim)
  try {
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    const parent = ui.core.conversation.get().chatId
    if (parent === null) throw new Error("Missing parent")
    await ui.create("Premier")
    await ui.create("En cours sur page deux")
    await ui.press("Lancer")
    await ui.close()
    ui = await open(sim, parent)
    await ui.press(/En cours sur page deux/u)
    await ui.finish(callAt(sim, 0).threadId, specification("Cadrage"))
    await ui.press("Valider")
    const dev = callAt(sim, 1)
    const client = fromOtherWindow(trackers)
    const [ticket] = await Effect.runPromise(client.byIds(["2"]))
    if (!ticket) throw new Error("Missing second ticket")
    await Effect.runPromise(client.update({ ...ticket, state: "closed" }))
    const sha = "c".repeat(40)
    sim.trees.commit(dev.threadId, sha)
    await ui.finish(dev.threadId, development(sha))
    expect(ui.panel().textContent).toContain("Ce ticket a changé")
    expect(sim.server.turns).toHaveLength(2)
    expect(sim.trees.active()).toHaveLength(0)
    await ui.press("Arrêter")
    await click(within(document.body).getByRole("button", { name: "Confirmer l’arrêt" }))
    expect(ui.panel().textContent).toContain("Arrêté")
  } finally {
    await ui.close()
  }
})
