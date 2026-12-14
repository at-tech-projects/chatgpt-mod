import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { act, fireEvent, waitFor, within } = await import("@testing-library/react")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(() => GlobalRegistrator.unregister())

type UI = Awaited<ReturnType<typeof open>>
type Simulator = ReturnType<typeof createCodexSimulator>

const guard = async (ui: UI) => {
  await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
  await ui.press("Créer la session encadrée")
}

// The person has not answered the repository access request yet. The first launch waits on it.
const holdAccess = (sim: Simulator) => {
  const service = sim.trees.service
  const original = service.requestAccess
  if (!original) throw new Error("Missing simulated access request")
  const { promise: answered, resolve: release } = Promise.withResolvers<void>()
  Object.assign(service, {
    requestAccess: (request: Parameters<typeof original>[0]) =>
      Effect.promise(() => answered).pipe(Effect.andThen(original(request))),
  })
  return async () => {
    await act(async () => {
      release()
      await answered
    })
  }
}

const subject = (sim: Simulator, index: number) =>
  ["Alpha", "Beta", "Gamma", "Delta"].find((title) => callAt(sim, index).text.includes(title))

test("tickets launched during a launch in progress start in request order after one access request", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const answer = holdAccess(sim)
  const ui = await open(sim)
  try {
    await guard(ui)
    await ui.create("Alpha")
    await ui.create("Beta")
    await ui.create("Gamma")
    expect(ui.find("Lancer les tickets prêts (3)")).toBeDefined()
    await ui.press("Lancer")
    const panel = within(ui.panel())
    expect(panel.getByText("Lancement en cours…")).toBeDefined()
    expect(ui.find("Lancer les tickets prêts (2)").hasAttribute("disabled")).toBe(false)
    await ui.press(/Alpha/u)
    await ui.press("Lancer")
    expect(panel.getByText("Lancement prévu après celui en cours…")).toBeDefined()
    expect(panel.queryByRole("button", { name: /Lancer les tickets prêts/u })).toBeNull()
    await ui.press(/Beta/u)
    expect(ui.find("Lancer").hasAttribute("disabled")).toBe(false)
    await ui.press("Lancer")
    expect(sim.trees.accessRequests).toEqual([])
    expect(sim.server.turns).toEqual([])
    await answer()
    await waitFor(() => {
      expect(sim.server.turns).toHaveLength(3)
    })
    expect([0, 1, 2].map((i) => subject(sim, i))).toEqual(["Gamma", "Alpha", "Beta"])
    expect(sim.trees.accessRequests).toHaveLength(1)
    expect(new Set(sim.trees.active().map((tree) => tree.branch)).size).toBe(3)
    expect(panel.queryByText(/Lancement/u)).toBeNull()
    expect(panel.queryByRole("alert")).toBeNull()
  } finally {
    await ui.close()
  }
})

test("a refused access withdraws the launches requested after it", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Cancelled",
  })
  const answer = holdAccess(sim)
  const ui = await open(sim)
  try {
    await guard(ui)
    await ui.create("Alpha")
    await ui.create("Beta")
    await ui.press("Lancer")
    await ui.press(/Alpha/u)
    await ui.press("Lancer")
    await answer()
    await waitFor(() => {
      expect(within(ui.panel()).getByRole("alert").textContent).toContain("ont été retirés")
    })
    expect(sim.trees.accessRequests).toHaveLength(1)
    expect(sim.server.turns).toEqual([])
    expect(ui.find("Lancer").hasAttribute("disabled")).toBe(false)
    expect(ui.find("Lancer les tickets prêts (2)")).toBeDefined()
  } finally {
    await ui.close()
  }
})

const plan = [
  "Voici le découpage.",
  "",
  "1. **Alpha**",
  "   Prérequis : aucun",
  "2. **Beta**",
  "   Prérequis : aucun",
  "3. **Gamma**",
  "   Prérequis : aucun",
  "4. **Delta**",
  "   Prérequis : Alpha",
].join("\n")

const split = async (ui: UI) => {
  await ui.press("Affiner un besoin")
  const form = () => within(within(document.body).getByRole("dialog"))
  fireEvent.change(form().getByLabelText("Besoin"), { target: { value: plan } })
  await click(form().getByRole("button", { name: "Examiner le découpage" }))
  await click(form().getByRole("button", { name: "Créer la sélection (4)" }))
  expect(form().getByText("4 tickets créés")).toBeDefined()
  expect(form().getByText(/#4 · Delta/u).textContent).toContain("Bloqué par Alpha")
  expect(form().getByRole("button", { name: "Lancer les tickets prêts (3)" })).toBeDefined()
  await click(form().getByRole("button", { name: "Fermer" }))
  expect(within(document.body).queryByRole("dialog")).toBeNull()
}

test("launching the ready tickets respects simultaneous tasks, prerequisites and each approval", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    await click(settings.getByRole("button", { name: "Réduire le nombre de tâches" }))
    await click(settings.getByRole("button", { name: "Enregistrer" }))
    await guard(ui)
    await split(ui)
    await ui.press(/Gamma/u)
    const panel = within(ui.panel())
    await click(panel.getByRole("combobox", { name: "Approbation de ce ticket" }))
    await click(within(document.body).getByRole("option", { name: "Manuelle" }))
    await ui.press("Lancer les tickets prêts (3)")
    expect(sim.server.turns).toHaveLength(2)
    // Delta waits for Alpha, so Alpha goes first. The others follow the list, newest first.
    expect([0, 1].map((i) => subject(sim, i))).toEqual(["Alpha", "Gamma"])
    expect(panel.queryByRole("button", { name: /Lancer les tickets prêts/u })).toBeNull()
    expect(ui.panel().textContent).toContain("Approbation · Manuelle")
    await ui.finish(callAt(sim, 1).threadId, specification("Synthèse Gamma"))
    expect(sim.server.turns).toHaveLength(3)
    expect(subject(sim, 2)).toBe("Beta")
    expect(sim.server.turns.some((turn) => turn.text.includes("Delta"))).toBe(false)
    await ui.press(/Delta/u)
    expect(ui.panel().textContent).toContain("Bloqué par Alpha")
    expect(ui.find("Lancer").hasAttribute("disabled")).toBe(true)
  } finally {
    await ui.close()
  }
})
