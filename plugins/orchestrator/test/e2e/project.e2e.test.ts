import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

GlobalRegistrator.register()
const { createCodexSimulator, fakeTrackers } = await import("@chatgpt-mod/sdk/testing")
const { act, fireEvent, within, waitFor } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { click, required } = await import("../fixture.ts")
const { open } = await import("../orchestrator-driver.ts")
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(() => GlobalRegistrator.unregister())

type Sim = ReturnType<typeof createCodexSimulator>
const dialog = () => within(within(document.body).getByRole("dialog", { name: "Nouveau ticket" }))
type Form = ReturnType<typeof dialog>
const editForm = (number: string) =>
  within(within(document.body).getByRole("dialog", { name: "Modifier #" + number }))
const search = (form: Form, value: string) => {
  fireEvent.change(form.getByLabelText("Rechercher un ticket à lier"), { target: { value } })
}
const choose = async (form: Form, query: string, name: string) => {
  search(form, query)
  await click(form.getByRole("button", { name }))
}
const prerequisite = async (form: Form, title: string) => {
  search(form, title)
  await click(form.getByRole("button", { name: (name) => name.endsWith(" " + title) }))
  await click(form.getByRole("button", { name: /^Prérequis/u }))
}

const start = async (sim: Sim) => {
  const host = await sim.spawn(plugin)
  host.core.showChat(null)
  host.core.composer.draft.set("Ne pas envoyer")
  const show = async (projectId: string) => {
    const [entry] = host.core.contextMenu.open({ kind: "project", projectId, name: "Atelier" })
    expect(entry?.label).toBe("Détails du projet")
    await act(async () => {
      entry?.select?.()
      await Effect.runPromise(Effect.yieldNow)
    })
  }
  await show("project")
  const panel = () => within(required(host.core.tabs.tab("orchestrator/project")))
  const press = (name: string | RegExp) => click(panel().getByRole("button", { name }))
  const create = async (title: string, depends?: string) => {
    await press("Nouveau ticket")
    const form = dialog()
    fireEvent.change(form.getByLabelText("Titre"), { target: { value: title } })
    if (depends !== undefined) await prerequisite(form, depends)
    await click(form.getByRole("button", { name: "Créer" }))
  }
  return { ...host, show, create, press, panel, dialog }
}

test("the project menu creates linked tickets without a chat and preserves the filter and draft", async () => {
  const sim = createCodexSimulator()
  const ui = await start(sim)
  try {
    await ui.create("Cadrage")
    await ui.create("Publication", "Cadrage")
    expect(ui.panel().getByText("Bloqué par Cadrage")).toBeDefined()
    await ui.press("Bloqués")
    fireEvent.change(ui.panel().getByLabelText("Rechercher un ticket"), {
      target: { value: "pub" },
    })
    await ui.press(/Publication/u)
    await ui.press("Retirer du suivi")
    await ui.press("Retirer")
    await ui.press("Restaurer")
    expect(ui.panel().getByLabelText("Rechercher un ticket")).toHaveProperty("value", "pub")
    expect(ui.core.conversation.get().chatId).toBeNull()
    expect(ui.core.composer.draft.get()).toBe("Ne pas envoyer")
    expect(sim.server.created).toEqual([])
    await ui.show("other")
    expect(ui.panel().queryByText("Publication")).toBeNull()
  } finally {
    await ui.close()
  }
})

test("a new session cannot bypass transitive prerequisites", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await start(sim)
  await ui.create("A")
  await ui.create("B", "A")
  await ui.create("C", "B")
  await ui.close()
  const other = await open(sim)
  try {
    await click(within(other.panel()).getByText("Session distincte avec contrôle local"))
    await other.press("Créer la session encadrée")
    await click(within(other.panel()).getByText("#3 C"))
    expect(other.find("Lancer")).toHaveProperty("disabled", true)
    expect(other.panel().textContent).toContain("Bloqué par B, A")
    expect(sim.server.turns).toEqual([])
  } finally {
    await other.close()
  }
})

test("local Markdown draft can be resumed after closing the editor and changing hosts", async () => {
  const sim = createCodexSimulator()
  const ui = await start(sim)
  try {
    await ui.press("Nouveau ticket")
    const draftForm = ui.dialog()
    const transfer = new DataTransfer()
    transfer.setData("text/plain", "## Exemple")
    fireEvent.paste(draftForm.getByLabelText("Description"), { clipboardData: transfer })
    expect(draftForm.getByRole("heading", { name: "Exemple" })).toBeDefined()
    await click(draftForm.getByRole("button", { name: "Garder un brouillon" }))
    await waitFor(() => {
      expect(draftForm.getByText("Reprendre le brouillon")).toBeDefined()
    })
  } finally {
    await ui.close()
  }
  const next = await start(sim)
  try {
    await next.press("Nouveau ticket")
    const form = next.dialog()
    await click(form.getByText("Reprendre le brouillon"))
    expect(form.getByRole("heading", { name: "Exemple" })).toBeDefined()
  } finally {
    await next.close()
  }
})

test("a previously enabled launch is rejected after another window links a prerequisite", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await start(sim)
  await ui.create("Cadrage")
  await ui.create("Migration")
  const stale = await open(sim)
  try {
    await click(within(stale.panel()).getByText("Session distincte avec contrôle local"))
    await stale.press("Créer la session encadrée")
    await click(within(stale.panel()).getByText("#2 Migration"))
    expect(stale.find("Lancer")).toHaveProperty("disabled", false)
    await ui.press(/Migration/u)
    await ui.press("Modifier le ticket")
    const form = editForm("2")
    await prerequisite(form, "Cadrage")
    await click(form.getByRole("button", { name: "Enregistrer" }))
    expect(stale.find("Lancer")).toHaveProperty("disabled", false)
    await stale.press("Lancer")
    expect(stale.panel().textContent).toContain("Prérequis non terminé")
    expect(sim.trees.accessRequests).toHaveLength(0)
    expect(sim.server.turns).toEqual([])
  } finally {
    await stale.close()
    await ui.close()
  }
})

test("a prerequisite cannot become its own indirect dependency", async () => {
  const ui = await start(createCodexSimulator())
  try {
    await ui.create("Amont")
    await ui.create("Aval", "Amont")
    await ui.press(/#1 Amont/u)
    await ui.press("Modifier le ticket")
    const form = editForm("1")
    search(form, "#1")
    expect(form.queryByRole("button", { name: "#1 Amont" })).toBeNull()
    await prerequisite(form, "Aval")
    expect(form.getByRole("button", { name: "Enregistrer" })).toHaveProperty("disabled", true)
    expect(form.getByRole("alert").textContent).toContain("circulaire")
    await click(form.getByRole("button", { name: "Retirer le prérequis · #2 Aval" }))
    expect(form.getByRole("button", { name: "Enregistrer" })).toHaveProperty("disabled", false)
  } finally {
    await ui.close()
  }
})

test("relations use one search, keep distinct roles and prevent duplicate links", async () => {
  const ui = await start(createCodexSimulator())
  try {
    await ui.create("Étude préalable")
    await ui.create("Références")
    await ui.press("Nouveau ticket")
    const form = dialog()
    const button = (name: string | RegExp) => form.getByRole("button", { name })
    fireEvent.change(form.getByLabelText("Titre"), { target: { value: "Livraison" } })
    await choose(form, "  eTUde  ", "#1 Étude préalable")
    await click(button(/^Parent/u))
    await choose(form, "#1", "#1 Étude préalable")
    expect(button(/^Parent/u)).toHaveProperty("disabled", true)
    await click(button(/^Prérequis/u))
    await choose(form, "1", "#1 Étude préalable")
    expect(button(/^Prérequis/u)).toHaveProperty("disabled", true)
    await click(button("Changer de ticket"))
    await choose(form, "references", "#2 Références")
    await click(button(/^Lien simple/u))
    await click(button("Créer"))
    await ui.press(/#3 Livraison/u)
    await ui.press("Modifier le ticket")
    const edit = editForm("3")
    const remove = async (name: string) => {
      await click(edit.getByRole("button", { name }))
      expect(edit.queryByRole("button", { name })).toBeNull()
    }
    await remove("Retirer le parent · #1 Étude préalable")
    await remove("Retirer le prérequis · #1 Étude préalable")
    await remove("Retirer le lien simple · #2 Références")
    await click(edit.getByRole("button", { name: "Enregistrer" }))
    expect(ui.panel().queryByText("Bloqué par Étude préalable")).toBeNull()
  } finally {
    await ui.close()
  }
})

test("the parent hierarchy rejects cycles and a simple link already works both ways", async () => {
  const ui = await start(createCodexSimulator())
  try {
    await ui.create("Groupe")
    await ui.press("Nouveau ticket")
    const form = dialog()
    fireEvent.change(form.getByLabelText("Titre"), { target: { value: "Tâche" } })
    await choose(form, "#1", "#1 Groupe")
    await click(form.getByRole("button", { name: /^Parent/u }))
    await choose(form, "#1", "#1 Groupe")
    await click(form.getByRole("button", { name: /^Lien simple/u }))
    await click(form.getByRole("button", { name: "Créer" }))
    await ui.press(/#1 Groupe/u)
    await ui.press("Modifier le ticket")
    const edit = editForm("1")
    await choose(edit, "#2", "#2 Tâche")
    expect(edit.getByRole("button", { name: /^Lien simple/u })).toHaveProperty("disabled", true)
    await click(edit.getByRole("button", { name: /^Parent/u }))
    expect(edit.getByRole("alert").textContent).toContain("descendant")
    expect(edit.getByRole("button", { name: "Enregistrer" })).toHaveProperty("disabled", true)
  } finally {
    await ui.close()
  }
})

test("relation search keeps its query when loading the next page", async () => {
  const sim = createCodexSimulator({ trackers: fakeTrackers({ pageSize: 1 }) })
  const setup = await start(sim)
  try {
    await setup.create("Cadrage")
    await setup.create("Maquette")
  } finally {
    await setup.close()
  }
  const ui = await start(sim)
  try {
    await ui.press(/#1 Cadrage/u)
    await ui.press("Modifier le ticket")
    const form = editForm("1")
    search(form, "maqu")
    expect(form.getByText(/Aucun résultat/u)).toBeDefined()
    await click(form.getByRole("button", { name: "Charger plus de tickets" }))
    await click(form.getByRole("button", { name: "#2 Maquette" }))
    await click(form.getByRole("button", { name: /^Lien simple/u }))
    await click(form.getByRole("button", { name: "Enregistrer" }))
    expect(ui.panel().getByRole("button", { name: "#2 Maquette" })).toBeDefined()
  } finally {
    await ui.close()
  }
  const next = await start(sim)
  try {
    await next.press(/#1 Cadrage/u)
    await next.press("Modifier le ticket")
    const form = editForm("1")
    await click(
      form.getByRole("button", { name: "Retirer le lien simple · Ticket hors liste · #2" }),
    )
    await click(form.getByRole("button", { name: "Enregistrer" }))
    expect(next.panel().queryByText("Ticket hors liste")).toBeNull()
  } finally {
    await next.close()
  }
})

test("removal from the editor can be cancelled, confirmed and reversed without saving edits", async () => {
  const ui = await start(createCodexSimulator())
  try {
    await ui.create("Cadrage")
    await ui.press(/#1 Cadrage/u)
    await ui.press("Modifier le ticket")
    const form = editForm("1")
    const remove = () => click(form.getByRole("button", { name: "Retirer du suivi" }))
    const prompt = () => within(form.getByRole("dialog", { name: "Retirer du suivi ?" }))
    fireEvent.change(form.getByLabelText("Titre"), { target: { value: "Modification" } })
    await remove()
    await click(prompt().getByRole("button", { name: "Annuler" }))
    expect(form.getByLabelText("Titre")).toHaveProperty("value", "Modification")
    await remove()
    await click(prompt().getByRole("button", { name: "Retirer" }))
    await waitFor(() => {
      expect(within(document.body).queryByRole("dialog", { name: "Modifier #1" })).toBeNull()
    })
    await ui.press("Restaurer")
    expect(ui.panel().getByRole("button", { name: /#1 Cadrage/u })).toBeDefined()
  } finally {
    await ui.close()
  }
})
