import { afterAll, afterEach, expect, test } from "bun:test"

import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

GlobalRegistrator.register()
const { createCodexSimulator, fakeStorage, fakeTrackers } = await import("@chatgpt-mod/sdk/testing")
const { Anchors, Trackers } = await import("@chatgpt-mod/sdk")
const { act, within, fireEvent, waitFor } = await import("@testing-library/react")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")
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
const check = (name: string | RegExp) => click(form().getByRole("checkbox", { name }))
const settings = async (ui: UI, name: string, option: RegExp) => {
  const panel = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
  await click(panel.getByRole("combobox", { name }))
  await click(within(document.body).getByRole("option", { name: option }))
  await click(panel.getByRole("button", { name: "Enregistrer" }))
}
const guard = async (ui: UI) => {
  await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
  await ui.press("Créer la session encadrée")
  const parent = ui.core.conversation.get().chatId
  if (parent === null) throw new Error("Missing guarded root")
  return parent
}

test("a single root question offers no conversion and never prefills a need", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true })
  const ui = await open(sim)
  try {
    ui.core.showChat(null)
    await click(
      within(required(ui.core.anchor(Anchors.NewChat.Setup.id))).getByRole("switch", {
        name: "Orchestrator",
      }),
    )
    ui.core.composer.draft.set("Faciliter les exports")
    await ui.core.composer.sendNewChat()
    const root = callAt(sim, 0)
    expect(root.text).toBe("Faciliter les exports\n\nSuivi du projet\nAucun ticket chargé.")
    await ui.finish(root.threadId, "**Quel format souhaitez-vous exporter ?**")
    const actions = within(required(ui.core.anchor(Anchors.Composer.Above.id)))
    await click(actions.getByRole("button", { name: "Déplier le pilotage" }))
    expect(actions.queryByRole("button", { name: "Créer depuis la réponse" })).toBeNull()
    await click(actions.getByRole("button", { name: "Affiner un besoin" }))
    expect(form().getByLabelText("Besoin")).toHaveProperty("value", "")
    expect(sim.server.created).toEqual([root.threadId])
  } finally {
    await ui.close()
  }
})

test("guided decisions survive pause and restart but do not cross chats, projects or sources", async () => {
  const storage = fakeStorage()
  const sim = createCodexSimulator({ storage })
  const ui = await open(sim)
  try {
    await ui.press("Affiner un besoin")
    field("Besoin", "Améliorer les exports")
    expect(form().getByText(/Pour qui et quel résultat/u)).toBeDefined()
    field("Résultat attendu", "Exporter un dossier")
    expect(form().getByText(/Quel exemple/u)).toBeDefined()
    field("Décisions retenues", "CSV uniquement")
    field("Questions ouvertes", "Quelle taille ?")
    field("Idées différées", "PDF")
    await press("Mettre de côté")
    expect(form().getByText("Fiche en pause")).toBeDefined()
  } finally {
    await ui.close()
  }
  const expectEmpty = async (options: { chatId?: string; projectId?: string }) => {
    const other = await open(createCodexSimulator({ storage, ...options }))
    try {
      if (!("chatId" in options || "projectId" in options))
        await settings(other, "Source des tickets", /^Markdown/u)
      await other.press("Affiner un besoin")
      expect(form().getByLabelText("Besoin")).toHaveProperty("value", "")
    } finally {
      await other.close()
    }
  }
  await expectEmpty({ chatId: "elsewhere" })
  await expectEmpty({ projectId: "elsewhere" })
  await expectEmpty({})
  const back = await open(sim)
  try {
    await settings(back, "Source des tickets", /^SQLite local/u)
    await back.press("Affiner un besoin")
    await press("Reprendre la fiche")
    expect(form().getByLabelText("Questions ouvertes")).toHaveProperty("value", "Quelle taille ?")
    await press("Relire dans l’éditeur")
    const body = form().getByLabelText("Description").textContent
    expect(body).toContain("CSV uniquement")
    expect(body).toContain("PDF")
    await press("Annuler")
    expect(back.panel().textContent).toContain("Ajoutez un ticket")
    expect(sim.server.turns).toEqual([])
  } finally {
    await back.close()
  }
})

test("a clear need may go straight to review, then only a confirmed save triggers compaction", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    await settings(ui, "Compactage du contexte", /^Après conversion/u)
    const parent = await guard(ui)
    await ui.press("Affiner un besoin")
    field("Besoin", "Retrouver les exports\nQuand je reviens, le dossier est sélectionné.")
    expect(form().getByText(/Relisez la proposition/u)).toBeDefined()
    await press("Relire dans l’éditeur")
    expect(sim.server.compactions).toEqual([])
    field("Titre", "Exports par projet")
    await press("Créer")
    expect(ui.panel().textContent).toContain("Exports par projet")
    await waitFor(() => {
      expect(sim.server.compactions).toEqual([parent])
    })
    await ui.emit({ kind: "compacted", threadId: parent, turnId: "native" })
    await ui.press("Affiner un besoin")
    expect(form().getByText("Conversion confirmée")).toBeDefined()
    expect(sim.server.compactions).toEqual([parent])
    expect(sim.server.turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test("a reviewed extension appends to the explicitly selected ticket", async () => {
  const sim = createCodexSimulator()
  const ui = await open(sim)
  try {
    await ui.create("Catalogue")
    await ui.press("Affiner un besoin")
    await press("Partir d’un ticket")
    await press("#1 Catalogue")
    field("Besoin", "Ajouter la recherche")
    await press("Compléter dans l’éditeur")
    expect(form().getByLabelText("Titre")).toHaveProperty("value", "Catalogue")
    await press("Enregistrer")
    expect(ui.panel().textContent).toContain("Ajouter la recherche")
    expect(sim.server.created).toEqual([])
  } finally {
    await ui.close()
  }
})

test("a scope change keeps the running ticket intact and can prepare an independent linked ticket", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    await guard(ui)
    await ui.create("Annuaire")
    await ui.press("Lancer")
    await ui.finish(
      callAt(sim, 0).threadId,
      JSON.stringify({
        status: "scope_change",
        question: "Ajouter les contacts ?",
        context: "Fichier séparé",
      }),
    )
    await ui.press(/Revoir le périmètre/u)
    expect(form().getByLabelText("Besoin")).toHaveProperty(
      "value",
      "Ajouter les contacts ?\n\nFichier séparé",
    )
    expect(form().getByRole("button", { name: "Compléter dans l’éditeur" })).toHaveProperty(
      "disabled",
      true,
    )
    await press("Préparer un ticket lié")
    field("Titre", "Contacts")
    await press("Créer")
    expect(ui.panel().textContent).toContain("Tickets liés")
    expect(sim.server.turns).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

test("selective creation preserves multiple dependencies and recovers after a partial refusal", async () => {
  let remaining = 0
  const trackers = fakeTrackers({
    failure: () => (--remaining === 0 ? "PermissionDenied" : undefined),
  })
  const sim = createCodexSimulator({ trackers, allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  const parent = await guard(ui)
  try {
    await settings(ui, "Compactage du contexte", /^Après conversion/u)
    await ui.press("Affiner un besoin")
    field("Besoin", "- Import\n- API\n- Bonus\n- Export")
    await press("Examiner le découpage")
    field("Titre 4", "Export CSV")
    await check(/Prérequis de 4 · 1/u)
    await check(/Prérequis de 4 · 2/u)
    await check("Retenir le résultat 2")
    expect(form().getByText(/Sélectionnez aussi/u)).toBeDefined()
    await check("Retenir le résultat 2")
    await check("Retenir le résultat 3")
    remaining = 2
    await press("Créer la sélection (3)")
    expect(form().getByText(/#1 · Import · Créé/u)).toBeDefined()
    expect(form().getByText(/Accès au tracker refusé/u)).toBeDefined()
    expect(sim.server.compactions).toEqual([])
  } finally {
    await ui.close()
  }
  const next = await open(sim, parent)
  try {
    await next.press("Affiner un besoin")
    await press("Créer la sélection (2)")
    expect(form().getByText("3 tickets créés")).toBeDefined()
    expect(form().getByText(/#3 · Export CSV/u)).toBeDefined()
    expect(form().getByRole("button", { name: "Revoir les résultats non créés" })).toBeDefined()
    expect(next.panel().textContent).not.toContain("#4 Bonus")
    expect(next.panel().textContent).toMatch(/Bloqué par (API, Import|Import, API)/u)
    await waitFor(() => {
      expect(sim.server.compactions).toEqual([parent])
    })
    expect(sim.server.turns).toEqual([])
  } finally {
    await next.close()
  }
})

test("decisions, deferred questions and deletion change only the local sheet", async () => {
  const sim = createCodexSimulator()
  const ui = await open(sim)
  try {
    await ui.press("Affiner un besoin")
    field("Besoin", "Export")
    field("Questions ouvertes", "Quel format ?\nQuelles langues ?")
    field("Décision pour cette question", "CSV")
    await press("Retenir la décision")
    await press("Reporter cette question")
    expect(form().getByLabelText("Décisions retenues")).toHaveProperty("value", "Quel format ? CSV")
    expect(form().getByLabelText("Idées différées")).toHaveProperty("value", "Quelles langues ?")
    await press("Enregistrer la fiche")
    await press("Abandonner la fiche")
    await press("Effacer la fiche locale")
    await ui.press("Affiner un besoin")
    expect(form().getByLabelText("Besoin")).toHaveProperty("value", "")
    expect(sim.server.created).toEqual([])
  } finally {
    await ui.close()
  }
})

test("an uncertain first creation cannot replay on reopening, even with no links", async () => {
  let lose = false
  const trackers = fakeTrackers({
    failure: () => {
      if (!lose) return
      lose = false
      return "Unconfirmed"
    },
  })
  const sim = createCodexSimulator({ trackers })
  const ui = await open(sim)
  try {
    await ui.press("Affiner un besoin")
    field("Besoin", "Exporter les données et importer les commandes")
    await press("Examiner le découpage")
    lose = true
    await press("Créer la sélection (2)")
    expect(form().getByText("Création à vérifier dans la source")).toBeDefined()
  } finally {
    await ui.close()
  }
  const back = await open(sim)
  try {
    await back.press("Affiner un besoin")
    expect(form().getByRole("button", { name: "Créer la sélection (2)" })).toHaveProperty(
      "disabled",
      true,
    )
    expect(back.panel().textContent).toContain("Ajoutez un ticket")
    await press("J’ai vérifié que ce ticket n’existe pas")
    expect(back.panel().textContent).toContain("Ajoutez un ticket")
    await press("Créer la sélection (2)")
    expect(form().getByText("2 tickets créés")).toBeDefined()
    expect(form().getByText(/#2 · importer les commandes/u)).toBeDefined()
    expect(sim.server.turns).toEqual([])
  } finally {
    await back.close()
  }
})

test("a lost tracker reply requires explicit link recovery and reconciliation before continuing", async () => {
  const tickets: TrackerTicket[] = []
  const trackers = Trackers.fromHost((request) =>
    Effect.sync(() => {
      if (request._tag === "List") return { _tag: "Page", tickets, nextCursor: null }
      if (request._tag !== "Create") throw new Error("Unexpected update")
      const id = String(tickets.length + 1)
      const ticket = {
        id,
        version: id,
        title: request.title,
        body: request.body,
        state: "open",
      } as const
      tickets.push(ticket)
      return id === "2" ? { _tag: "Error", code: "Unconfirmed" } : { _tag: "Saved", ticket }
    }),
  )
  const sim = createCodexSimulator({ trackers })
  const first = await open(sim)
  try {
    await first.press("Affiner un besoin")
    field("Besoin", "- Stockage\n- Saisie\n- Recherche")
    await press("Examiner le découpage")
    await check(/Prérequis de 2 · 1/u)
    await press("Créer la sélection (3)")
    expect(form().getByText(/Résolvez d’abord les liens/u)).toBeDefined()
    expect(tickets).toHaveLength(2)
  } finally {
    await first.close()
  }
  const project = await open(sim)
  try {
    const [item] = project.core.contextMenu.open({
      kind: "project",
      projectId: "project",
      name: "Atelier",
    })
    await act(async () => {
      item?.select?.()
      await Effect.runPromise(Effect.yieldNow)
    })
    const panel = within(required(project.core.tabs.tab("orchestrator/project")))
    await click(panel.getByRole("button", { name: "Associer les liens et fichiers à ce ticket" }))
    expect(tickets).toHaveLength(2)
  } finally {
    await project.close()
  }
  const back = await open(sim)
  try {
    await back.press("Affiner un besoin")
    await press("Confirmer #2 Saisie et ses liens")
    expect(tickets).toHaveLength(2)
    await press("Créer la sélection (1)")
    expect(tickets.map((t) => t.title)).toEqual(["Stockage", "Saisie", "Recherche"])
    expect(sim.server.turns).toEqual([])
  } finally {
    await back.close()
  }
})

test("an editor opened before a competing sheet save cannot convert the newer revision", async () => {
  const sim = createCodexSimulator()
  const first = await open(sim)
  try {
    await first.press("Affiner un besoin")
    field("Besoin", "Première version")
    await press("Relire dans l’éditeur")
    const second = await open(sim)
    try {
      await second.press("Affiner un besoin")
      const newer = within(within(second.panel()).getByRole("dialog"))
      fireEvent.change(newer.getByLabelText("Besoin"), { target: { value: "Version révisée" } })
      await click(newer.getByRole("button", { name: "Enregistrer la fiche" }))
    } finally {
      await second.close()
    }
    await press("Créer")
    expect(form().getByText(/Fiche modifiée/u)).toBeDefined()
    await press("Annuler")
    await first.press("Affiner un besoin")
    expect(form().getByLabelText("Besoin")).toHaveProperty("value", "Version révisée")
    expect(first.panel().textContent).toContain("Ajoutez un ticket")
  } finally {
    await first.close()
  }
})
