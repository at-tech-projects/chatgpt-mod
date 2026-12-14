import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { fireEvent, within } = await import("@testing-library/react")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click } = await import("../fixture.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(() => GlobalRegistrator.unregister())

const guard = async (ui: Awaited<ReturnType<typeof open>>) => {
  await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
  await ui.press("Créer la session encadrée")
  const root = ui.core.conversation.get().chatId
  if (root === null || root === "chat") throw new Error(ui.panel().textContent)
  return root
}

test.each([
  ["Cancelled", "Accès au dépôt annulé"],
  ["NotRepository", "à la racine d’un dépôt Git"],
  ["Conflict", "L’accès au dépôt n’a pas pu être confirmé"],
  ["Unavailable", "Accès au dépôt indisponible"],
] as const)(
  "a %s reply leaves the ticket untouched until another launch",
  async (reply, message) => {
    const sim = createCodexSimulator({ allowGuardedSession: true, requestWorktreeAccess: reply })
    const ui = await open(sim)
    try {
      const root = await guard(ui)
      await ui.create("Exporter le rapport")
      await ui.press("Lancer")
      expect(within(ui.panel()).getByRole("alert").textContent).toContain(message)
      await ui.press("Actualiser")
      expect(sim.trees.accessRequests).toHaveLength(1)
      expect(ui.find("Lancer").hasAttribute("disabled")).toBe(false)
      await ui.press("Lancer")
      expect(sim.trees.accessRequests).toHaveLength(2)
      expect(sim.server.created).toEqual([root])
      expect(sim.server.turns).toEqual([])
      expect(sim.trees.active()).toEqual([])
    } finally {
      await ui.close()
    }
  },
)

test("one explicit confirmation covers a batch and later launches on the same project", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await open(sim)
  try {
    await guard(ui)
    await ui.create("Alpha")
    await ui.create("Beta")
    const form = await ui.add("Préparer un lot")
    for (const box of form.getAllByRole("checkbox")) fireEvent.click(box)
    expect(sim.trees.accessRequests).toEqual([])
    await click(form.getByRole("button", { name: "Lancer 2 tickets" }))
    expect(sim.trees.accessRequests).toHaveLength(1)
    expect(sim.server.turns).toHaveLength(2)
    expect(sim.trees.active()).toHaveLength(2)
    await ui.create("Gamma")
    await ui.press("Lancer")
    expect(sim.server.turns).toHaveLength(3)
    expect(sim.trees.accessRequests).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

test("a revoked session cannot request repository access even with a stale launch button", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await open(sim)
  try {
    const root = await guard(ui)
    await ui.create("Ne pas lancer")
    sim.server.revoke(root)
    await ui.press("Lancer")
    expect(ui.panel().textContent).toContain("Exécution bloquée")
    expect(sim.trees.accessRequests).toEqual([])
    expect(sim.server.turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test("revocation requires an explicit launch on the tracked ticket and never implies approval", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    allowWorktrees: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await open(sim)
  try {
    await guard(ui)
    await ui.create("Conserver la proposition")
    await ui.press("Lancer")
    sim.trees.authorize(false)
    await ui.finish(callAt(sim, 0).threadId, specification("Proposition à relire"))
    await ui.press("Actualiser")
    expect(sim.trees.accessRequests).toEqual([])
    expect(sim.server.turns).toHaveLength(1)
    await ui.press("Rétablir l’accès")
    expect(sim.trees.accessRequests).toHaveLength(1)
    expect(ui.find("Relire la spécification").hasAttribute("disabled")).toBe(false)
    expect(sim.server.turns).toHaveLength(1)
    await ui.press("Valider")
    expect(sim.server.turns).toHaveLength(2)
    expect(sim.trees.accessRequests).toHaveLength(1)
  } finally {
    await ui.close()
  }
})
