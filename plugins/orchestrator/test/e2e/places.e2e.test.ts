import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, fireEvent } = await import("@testing-library/react")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

// Three tickets with four specialists need fifteen agents. The session has twelve places.
test("a reduced session capacity is reloaded at rest and three tickets never see a refusal", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    await click(settings.getByRole("radio", { name: "4 spécialistes" }))
    await click(settings.getByRole("button", { name: "Enregistrer" }))
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await click(within(ui.panel()).getByRole("radio", { name: "12 agents" }))
    await ui.press("Créer la session encadrée")
    const parent = ui.core.conversation.get().chatId
    if (parent === null || parent === "chat") throw new Error("Missing guarded parent")
    expect(sim.server.threadCapacity(parent)).toBe(12)
    await ui.create("Alpha")
    await ui.create("Beta")
    await ui.create("Gamma")
    const form = await ui.add("Préparer un lot")
    for (const box of form.getAllByRole("checkbox")) fireEvent.click(box)
    await click(form.getByRole("button", { name: "Lancer 3 tickets" }))
    // Each answer may start the next agents. Answer in order until no turn is left.
    const answer = async (done: number, peak: number): Promise<number> => {
      if (done >= sim.server.turns.length) return peak
      const used = Math.max(peak, sim.server.usedPlaces(parent) ?? 0)
      const call = callAt(sim, done)
      const synthesis = call.text.includes("spécification unique")
      await ui.finish(call.threadId, synthesis ? specification("Synthèse " + String(done)) : "Avis")
      return answer(done + 1, used)
    }
    const peak = await answer(0, 0)
    expect(sim.server.turns).toHaveLength(15)
    expect(sim.server.created).toHaveLength(16)
    expect(sim.server.recycled.length).toBeGreaterThan(0)
    expect(sim.server.recycled.every((id) => id === parent)).toBe(true)
    expect(peak).toBeLessThanOrEqual(12)
    const refused = sim.server
      .thread(parent)
      .turns.flatMap((turn) => turn.items)
      .filter((item) => item.kind === "agent-call" && item.status === "failed")
    expect(refused).toEqual([])
    expect(ui.panel().textContent).not.toContain("refusé")
    expect(ui.panel().textContent).toContain("Spécification à valider")
  } finally {
    await ui.close()
  }
}, 20_000)
