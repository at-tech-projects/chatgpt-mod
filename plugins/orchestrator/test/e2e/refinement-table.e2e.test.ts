import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, fireEvent, waitFor } = await import("@testing-library/react")
const { open } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
const { rentalList, rentalPlan } = await import("../refinement/rental-plan.ts")
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(() => GlobalRegistrator.unregister())

type UI = Awaited<ReturnType<typeof open>>
const form = () => within(within(document.body).getByRole("dialog"))
const field = (label: string, value: string) => {
  fireEvent.change(form().getByLabelText(label), { target: { value } })
}
const press = (name: string | RegExp) => click(form().getByRole("button", { name }))
const box = (name: RegExp) => form().getByRole("checkbox", { name })
const guard = async (ui: UI) => {
  const panel = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
  await click(panel.getByRole("combobox", { name: "Compactage du contexte" }))
  await click(within(document.body).getByRole("option", { name: /^Après conversion/u }))
  await click(panel.getByRole("button", { name: "Enregistrer" }))
  await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
  await ui.press("Créer la session encadrée")
  const parent = ui.core.conversation.get().chatId
  if (parent === null) throw new Error("Missing guarded root")
  return parent
}

test("a proposed ticket table becomes linked tickets with its examples as shared context", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    const parent = await guard(ui)
    await ui.press("Affiner un besoin")
    field("Besoin", rentalPlan)
    await press("Examiner le découpage")
    expect(form().getByLabelText("Titre 4")).toHaveProperty(
      "value",
      "Produire un devis de location",
    )
    const body = form().getByLabelText("Description 2").textContent
    expect(body).toContain("Détecter les chevauchements")
    expect(body).toContain("126 € total")
    expect(box(/Prérequis de 2 · 1/u)).toHaveProperty("checked", true)
    expect(box(/Prérequis de 3 · 2/u)).toHaveProperty("checked", false)
    expect(box(/Prérequis de 4 · 1/u)).toHaveProperty("checked", false)
    expect(box(/Prérequis de 4 · 2/u)).toHaveProperty("checked", true)
    expect(box(/Prérequis de 4 · 3/u)).toHaveProperty("checked", true)
    await press("Créer la sélection (4)")
    // The sheet ends on what was created and what can start. Nothing starts on its own.
    expect(form().getByText("4 tickets créés")).toBeDefined()
    expect(form().getByText(/#1 · Valider une période/u).textContent).toContain("Prêt à lancer")
    expect(form().getByText(/#4 · Produire un devis/u).textContent).toContain("Bloqué par")
    expect(form().queryByRole("button", { name: /Créer la sélection/u })).toBeNull()
    await press("Fermer")
    expect(within(document.body).queryByRole("dialog")).toBeNull()
    expect(within(ui.panel()).getByRole("heading", { level: 3 }).textContent).toBe(
      "#1 Valider une période de location",
    )
    expect(ui.panel().textContent).toMatch(/Calculer le tarif d’une locationBloqué par Valider/u)
    await waitFor(() => {
      expect(sim.server.compactions).toEqual([parent])
    })
    expect(sim.server.turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test("a proposed numbered list creates the same linked tickets as the table", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    await guard(ui)
    await ui.press("Affiner un besoin")
    field("Besoin", rentalList)
    await press("Examiner le découpage")
    expect(form().getByLabelText("Titre 1")).toHaveProperty(
      "value",
      "Valider une période de location",
    )
    const body = form().getByLabelText("Description 4").textContent
    expect(body).toContain("fournir le détail du tarif")
    expect(body).toContain("126 € total")
    expect(body).not.toContain("Prérequis")
    expect(box(/Prérequis de 2 · 1/u)).toHaveProperty("checked", true)
    expect(box(/Prérequis de 3 · 1/u)).toHaveProperty("checked", true)
    expect(box(/Prérequis de 4 · 1/u)).toHaveProperty("checked", false)
    expect(box(/Prérequis de 4 · 2/u)).toHaveProperty("checked", true)
    expect(box(/Prérequis de 4 · 3/u)).toHaveProperty("checked", true)
    expect(form().queryByText(/Vérifiez les prérequis non reconnus/u)).toBeNull()
    await press("Créer la sélection (4)")
    expect(form().getByText("4 tickets créés")).toBeDefined()
    expect(ui.panel().textContent).toMatch(/Produire un devis de locationBloqué par/u)
    // A new sheet starts empty. The tickets stay.
    await press("Commencer une autre fiche")
    expect(within(document.body).queryByRole("dialog")).toBeNull()
    await ui.press("Affiner un besoin")
    expect(form().getByLabelText("Besoin")).toHaveProperty("value", "")
    expect(ui.panel().textContent).toContain("Produire un devis de location")
    expect(sim.server.turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test.each([
  ["table", rentalPlan.replace("| Disponibilité et tarif |", "| Paiement |")],
  ["list", rentalList.replace("Prérequis : 2 et 3", "Prérequis : 2 et Paiement")],
])(
  "an unrecognized prerequisite in a %s blocks creation until a person checks it",
  async (_, reply) => {
    const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
    const ui = await open(sim)
    try {
      await guard(ui)
      await ui.press("Affiner un besoin")
      field("Besoin", reply)
      await press("Examiner le découpage")
      expect(box(/Prérequis de 4 · 3/u)).toHaveProperty("checked", false)
      expect(form().getByText(/Vérifiez les prérequis non reconnus/u)).toBeDefined()
      expect(form().getByRole("button", { name: "Créer la sélection (4)" })).toHaveProperty(
        "disabled",
        true,
      )
      await click(box(/J’ai vérifié les prérequis non reconnus · .*Paiement/u))
      expect(form().queryByText(/Vérifiez les prérequis non reconnus/u)).toBeNull()
      expect(form().getByRole("button", { name: "Créer la sélection (4)" })).toHaveProperty(
        "disabled",
        false,
      )
    } finally {
      await ui.close()
    }
  },
)
