import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, fireEvent, waitFor } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
const { rentalPlan } = await import("../refinement/rental-plan.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

type Simulator = ReturnType<typeof createCodexSimulator>
// The answer seen in the real run: a final table, then a sentence about creating the tickets.
const reply =
  rentalPlan + "\nOuvrez Suivi et choisissez « Examiner le découpage » pour créer ces tickets."

/** A guarded root started from the new-chat screen, whose first reply proposes a split. */
const proposed = async (sim: Simulator) => {
  const host = await sim.spawn(plugin)
  try {
    host.core.showChat(null)
    const setup = within(required(host.core.anchor(Anchors.NewChat.Setup.id)))
    await click(setup.getByRole("switch", { name: "Orchestrator" }))
    host.core.composer.draft.set("Louer des vélos\nJe veux un devis fiable avant de réserver.")
    expect(await host.core.composer.sendNewChat()).toBe(true)
    await host.finish(callAt(sim, 0).threadId, reply)
    const panel = () => within(required(host.core.tabs.tab("orchestrator/ticket")))
    return { ...host, panel }
  } catch (error) {
    await host.close()
    throw error
  }
}

const form = () => within(within(document.body).getByRole("dialog"))
const press = (name: string | RegExp) => click(form().getByRole("button", { name }))

test("a split proposed by the root is offered in Suivi and opens directly on its results", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await proposed(sim)
  try {
    const offer = within(await ui.panel().findByRole("region", { name: "Découpage proposé" }))
    expect(offer.getByText("Découpage proposé · 4 tickets")).toBeDefined()
    expect(offer.getByText("Produire un devis de location")).toBeDefined()
    await click(offer.getByRole("button", { name: "Examiner le découpage" }))
    // The results are already filled in. The need step is skipped.
    expect(await form().findByLabelText("Titre 4")).toHaveProperty(
      "value",
      "Produire un devis de location",
    )
    expect(form().queryByLabelText("Besoin")).toBeNull()
    expect(form().getByRole("checkbox", { name: /Prérequis de 2 · 1/u })).toHaveProperty(
      "checked",
      true,
    )
    // Closing without creating keeps the offer.
    fireEvent.keyDown(within(document.body).getByRole("dialog"), { key: "Escape" })
    expect(ui.panel().getByText("Découpage proposé · 4 tickets")).toBeDefined()
    await click(ui.panel().getByRole("button", { name: "Examiner le découpage" }))
    await press("Créer la sélection (4)")
    expect(form().getByText("4 tickets créés")).toBeDefined()
    expect(form().getByRole("button", { name: "Lancer les tickets prêts (1)" })).toBeDefined()
    await press("Fermer")
    // Once its tickets exist, the reply no longer offers the split.
    expect(ui.panel().queryByRole("region", { name: "Découpage proposé" })).toBeNull()
    expect(ui.panel().getByRole("heading", { level: 3 }).textContent).toBe(
      "#1 Valider une période de location",
    )
    expect(sim.server.turns).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

test("the steering bar opens the same results and a launch from the summary starts the ready ticket", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await proposed(sim)
  try {
    const actions = within(required(ui.core.anchor(Anchors.Composer.Above.id)))
    await click(actions.getByRole("button", { name: "Déplier le pilotage" }))
    await click(await actions.findByRole("button", { name: "Examiner le découpage" }))
    expect(await form().findByLabelText("Titre 1")).toHaveProperty(
      "value",
      "Valider une période de location",
    )
    await press("Créer la sélection (4)")
    await press("Lancer les tickets prêts (1)")
    expect(within(document.body).queryByRole("dialog")).toBeNull()
    // Only the ticket without prerequisites starts.
    await waitFor(() => {
      expect(sim.server.turns).toHaveLength(2)
    })
    expect(callAt(sim, 1).text).toContain("Valider une période de location")
    expect(sim.server.turns.some((turn) => turn.text.includes("Produire un devis"))).toBe(false)
  } finally {
    await ui.close()
  }
})

test("a reply without a ticket table offers no split", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true })
  const host = await sim.spawn(plugin)
  try {
    host.core.showChat(null)
    const setup = within(required(host.core.anchor(Anchors.NewChat.Setup.id)))
    await click(setup.getByRole("switch", { name: "Orchestrator" }))
    host.core.composer.draft.set("Louer des vélos")
    expect(await host.core.composer.sendNewChat()).toBe(true)
    await host.finish(
      callAt(sim, 0).threadId,
      "Je propose un ticket **Devis** avec ses critères.\n- Refuser une durée nulle.",
    )
    const panel = within(required(host.core.tabs.tab("orchestrator/ticket")))
    await panel.findByRole("button", { name: "Affiner un besoin" })
    expect(panel.queryByRole("region", { name: "Découpage proposé" })).toBeNull()
  } finally {
    await host.close()
  }
})
