import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within } = await import("@testing-library/react")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

// The first model stands for a provider that rejects the dispatch tool output.
const simulator = () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  sim.server.coordination.models.splice(0, Infinity, "strict", "tolerant")
  sim.server.coordination.failing.add("strict")
  return sim
}

const guardedTicket = async (ui: Awaited<ReturnType<typeof open>>) => {
  await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
  await ui.press("Créer la session encadrée")
  await ui.create("Recherche par titre")
}

const blocked = (text: string) =>
  ["Exécution bloquée", "Protection de la conversation non confirmée", "refusé"].filter((part) =>
    text.includes(part),
  )

test("a provider error on the first dispatch falls back to the next model, keeps the guard and the model", async () => {
  const sim = simulator()
  const ui = await open(sim)
  try {
    await guardedTicket(ui)
    await ui.press("Lancer")
    const parent = ui.core.conversation.get().chatId ?? ""
    expect(sim.server.coordination.attempts).toEqual([
      { parentId: parent, model: "strict", channel: "output", failed: true },
      { parentId: parent, model: "strict", channel: "instructions", failed: true },
      { parentId: parent, model: "tolerant", channel: "instructions", failed: false },
    ])
    expect(sim.server.recycled).toEqual([])
    expect(blocked(ui.panel().textContent)).toEqual([])
    const spec = callAt(sim, 0)
    expect(sim.server.thread(spec.threadId).parentThreadId).toBe(parent)
    await ui.finish(spec.threadId, specification("Titre retrouvé"))
    await ui.press("Valider")
    expect(sim.server.turns).toHaveLength(2)
    // The remembered model is used directly for the next agent.
    expect(sim.server.coordination.attempts.at(-1)).toEqual({
      parentId: parent,
      model: "tolerant",
      channel: "instructions",
      failed: false,
    })
    expect(sim.server.coordination.attempts).toHaveLength(4)
    await click(within(ui.panel()).getByRole("button", { name: "Détails techniques" }))
    expect(within(document.body).getByRole("dialog").textContent).toContain(
      "La coordination utilise tolerant",
    )
  } finally {
    await ui.close()
  }
})

test("an explicit model is used alone, its failure is explained and a resumption renews it", async () => {
  const sim = simulator()
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    await click(settings.getByRole("combobox", { name: "Modèle de coordination" }))
    await click(within(document.body).getByRole("option", { name: "strict" }))
    await click(settings.getByRole("button", { name: "Enregistrer" }))
    await guardedTicket(ui)
    await ui.press("Lancer")
    // An explicit model only changes channel, never model.
    expect(sim.server.coordination.attempts.map(({ model }) => model)).toEqual(["strict", "strict"])
    expect(ui.panel().textContent).toContain("Le fournisseur du modèle de coordination a refusé")
    expect(ui.panel().textContent).not.toContain("Exécution bloquée")
    expect(sim.server.recycled).toEqual([])
    sim.server.coordination.failing.delete("strict")
    await ui.press("Reprendre")
    expect(sim.server.coordination.attempts.map(({ model }) => model)).toEqual([
      "strict",
      "strict",
      "strict",
    ])
    expect(sim.server.turns).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

// Like Sonnet through opencodex: the only model rejects the tool output without call_id.
test("automatic coordination with a model that rejects the tool output delegates through the turn instructions", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  sim.server.coordination.models.splice(0, Infinity, "anthropic/claude-sonnet-5-5")
  sim.server.coordination.rejectsOutput.add("anthropic/claude-sonnet-5-5")
  const ui = await open(sim)
  try {
    await guardedTicket(ui)
    await ui.press("Lancer")
    const channels = () =>
      sim.server.coordination.attempts.map(({ channel, failed }) => [channel, failed])
    expect(channels()).toEqual([
      ["output", true],
      ["instructions", false],
    ])
    expect(sim.server.recycled).toEqual([])
    expect(blocked(ui.panel().textContent)).toEqual([])
    const spec = callAt(sim, 0)
    await ui.finish(spec.threadId, specification("Titre retrouvé"))
    await ui.press("Valider")
    expect(sim.server.turns).toHaveLength(2)
    // The parent keeps the channel: the next request sends no tool output.
    expect(channels().at(-1)).toEqual(["instructions", false])
    expect(channels()).toHaveLength(3)
    expect(blocked(ui.panel().textContent)).toEqual([])
    await click(within(ui.panel()).getByRole("button", { name: "Détails techniques" }))
    expect(within(document.body).getByRole("dialog").textContent).toContain(
      "La demande passe par les consignes du tour",
    )
  } finally {
    await ui.close()
  }
})
