import { afterAll, afterEach, expect, mock, test } from "bun:test"

import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { Board, TrackingView, TicketProgress } from "../src/board.ts"

GlobalRegistrator.register()
const { writable } = await import("@chatgpt-mod/sdk")
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react")
const { Inspector, Overview, Summary, TrackerSettings } = await import("../src/views/index.tsx")
afterEach(cleanup)
afterAll(() => GlobalRegistrator.unregister())

const first: TrackerTicket = {
  id: "142",
  title: "Brouillons",
  body: "Hors ligne",
  state: "open",
  version: "v1",
}
const second = { ...first, id: "143", title: "Recherche" }

test("local identifiers have a short label and stay searchable by their full value", async () => {
  const { ticketNumber, matches, itemsFor } = await import("../src/views/model.ts")
  const id = "208f7d8dc3d580ab68c4253b137d1f36"
  expect(ticketNumber(id)).toBe("#208f7d8d")
  expect(ticketNumber("142")).toBe("#142")
  const { board } = fixture({ tickets: [{ ...first, id }] })
  expect(itemsFor(board.view.get()).some((item) => matches(item, id))).toBe(true)
  render(<Inspector board={board} />)
  expect(screen.getByRole("heading", { name: first.title })).toBeDefined()
  expect(screen.getAllByText(first.title)).toHaveLength(1)
  expect(screen.getByRole("tabpanel").textContent).not.toContain(id.slice(0, 8))
  const details = button("Détails techniques")
  act(() => {
    details.focus()
  })
  fireEvent.click(details)
  expect(screen.getByText(id)).toBeDefined()
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  expect(document.activeElement).toBe(details)
})
const decision: TicketProgress = {
  id: first.id,
  phase: "Spécification",
  state: "waiting",
  agent: "Ada",
  revision: 5,
  detail: "Conflit de versions",
  history: ["Premier passage"],
  steps: [
    { label: "Spécification", state: "waiting", attempt: 2, evidence: "Révision approuvable" },
  ],
}
const running: TicketProgress = {
  ...decision,
  id: second.id,
  phase: "Tests",
  state: "active",
  agent: "Lin",
  agentId: "child",
  detail: "18 sur 24",
  history: ["Tests démarrés"],
  steps: [{ label: "Tests", state: "active", attempt: 1, evidence: "" }],
}

const fixture = (options: Partial<TrackingView> = {}) => {
  const view = writable<TrackingView>({
    projectId: "project-demo",
    project: "Atlas",
    source: { kind: "sqlite" },
    tickets: [first, second],
    progress: [decision, running],
    selected: first.id,
    protectedSession: { status: "protected", chatId: "local", reason: "" },
    busy: false,
    error: "",
    more: false,
    concurrency: 3,
    summary: "Deux tickets suivis",
    ...options,
  })
  const board = {
    view,
    select: (selected: string | null) => {
      view.set({ ...view.get(), selected })
    },
    refresh: mock((): void => undefined),
    loadMore: mock((): void => undefined),
    protect: mock((): void => undefined),
    create: mock((): void => undefined),
    update: mock((): void => undefined),
    configure: mock((): void => undefined),
    act: mock((): void => undefined),
    startBatch: mock((): void => undefined),
    insertSummary: mock((): void => undefined),
  } satisfies Board
  const patch = (change: Partial<TrackingView>) => {
    act(() => {
      view.set({ ...view.get(), ...change })
    })
  }
  return { board, patch }
}

const button = (name: string | RegExp) => screen.getByRole("button", { name })
const click = (name: string | RegExp) => fireEvent.click(button(name))
const disabled = (name: string) => button(name).hasAttribute("disabled")
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } })
const add = (name: string) => {
  click("Ajouter")
  fireEvent.click(screen.getByRole("menuitem", { name }))
}

test("summary is one header button, opens the inspector without changing the addressee", () => {
  const { board, patch } = fixture()
  const open = mock((): void => undefined)
  render(<Summary board={board} onOpen={open} />)
  expect(screen.getAllByRole("button")).toHaveLength(1)
  click("1 à valider")
  patch({ progress: [running] })
  expect(button("1 en cours")).toBeDefined()
  expect(open).toHaveBeenCalledTimes(1)
  patch({ progress: [] })
  expect(button("Suivi")).toBeDefined()
  expect(board.insertSummary).not.toHaveBeenCalled()
})

test("overview filters, expands, searches and selects before navigation", () => {
  const { board } = fixture({ more: true })
  const targets: (string | null)[] = []
  const inspect = () => {
    targets.push(board.view.get().selected)
  }
  render(<Overview board={board} onInspect={inspect} />)
  click(/^À décider/u)
  expect(screen.queryByText("Recherche")).toBeNull()
  button("Replier #142").focus()
  click("Replier #142")
  expect(board.view.get().selected).toBeNull()
  expect(document.activeElement).toBe(button("Déplier #142"))
  expect(document.activeElement?.getAttribute("aria-expanded")).toBe("false")
  click("Déplier #142")
  expect(targets).toEqual([])
  click("Examiner la décision")
  expect(targets).toEqual(["142"])
  click(/^Tous/u)
  click("Rechercher")
  type("Rechercher un ticket", "lin")
  expect(screen.queryByText("Brouillons")).toBeNull()
  click(/#143 Recherche/u)
  expect(targets).toEqual(["142", "143"])
  click("Charger plus de tickets")
  expect(board.loadMore).toHaveBeenCalledTimes(1)
  expect(board.act).not.toHaveBeenCalled()
})

test("blocked protection prevents execution but permits an explicit request and ticket preparation", () => {
  const reason = "Codex peut encore autoriser l’agent principal à modifier vos fichiers."
  const { board, patch } = fixture({
    protectedSession: { status: "blocked", reason, chatId: "local" },
    progress: [],
  })
  render(<Inspector board={board} />)
  expect(disabled("Lancer")).toBe(true)
  expect(screen.getByText(reason)).toBeDefined()
  expect(screen.getByText(/Le chat d’origine reste inchangé/u)).toBeDefined()
  expect(screen.queryByText(/confirmez l’accès au dépôt/u)).toBeNull()
  expect(disabled("Session protégée distincte")).toBe(false)
  click("Session protégée distincte")
  expect(board.protect).toHaveBeenCalledTimes(1)
  patch({ error: reason })
  expect(screen.getAllByText(reason)).toHaveLength(1)
  const refusal =
    "Aucun chat créé. Cette version ne peut pas réserver les modifications aux sous-agents."
  patch({ error: refusal })
  expect(screen.getByRole("alert").textContent).toBe(refusal)
  patch({ error: "", protectedSession: null })
  expect(disabled("Lancer")).toBe(true)
  expect(screen.queryByText(reason)).toBeNull()
  add("Nouveau ticket")
  expect(disabled("Créer")).toBe(true)
  type("Titre", "  Export  ")
  type("Description", "Format PDF")
  click("Créer")
  expect(board.create).toHaveBeenCalledWith("Export", "Format PDF")
  expect(board.act).not.toHaveBeenCalled()
  expect(board.startBatch).not.toHaveBeenCalled()
})

test("worktree permission and parent protection are independent, including during confirmation", () => {
  const { board, patch } = fixture({ selected: second.id })
  render(<Inspector board={board} />)
  expect(screen.queryByText(/confirmez l’accès au dépôt/u)).toBeNull()
  click("Arrêter")
  const reason = "Réservation de délégation indisponible."
  patch({
    protectedSession: { status: "blocked", reason, chatId: "local" },
    worktreesAvailable: false,
  })
  expect(disabled("Confirmer l’arrêt")).toBe(true)
  click("Annuler")
  for (const label of ["Pause", "Arrêter", "Préciser à l’agent"]) expect(disabled(label)).toBe(true)
  expect(disabled("Session protégée distincte")).toBe(false)
  expect(screen.getByText(reason)).toBeDefined()
  expect(screen.queryByText("project-demo")).toBeNull()
  expect(screen.queryByText("Rétablir l’accès")).toBeNull()
  expect(screen.queryByText(/confirmez l’accès au dépôt/u)).toBeNull()
  patch({ worktreesAvailable: true })
  expect(disabled("Pause")).toBe(true)
  expect(board.act).not.toHaveBeenCalled()
  expect(board.protect).not.toHaveBeenCalled()
})

test("a protected parent can launch or restore access without enabling other actions", () => {
  const { board, patch } = fixture()
  render(<Inspector board={board} />)
  click("Demander une correction")
  type("Correction demandée", "Revoir les tests")
  patch({ worktreesAvailable: false })
  expect(disabled("Envoyer")).toBe(true)
  click("Annuler")
  expect(disabled("Rétablir l’accès")).toBe(false)
  expect(screen.queryByRole("button", { name: "Session protégée distincte" })).toBeNull()
  expect(disabled("Valider")).toBe(true)
  expect(disabled("Demander une correction")).toBe(true)
  patch({ selected: second.id })
  expect(disabled("Préciser à l’agent")).toBe(true)
  expect(disabled("Pause")).toBe(true)
  expect(disabled("Arrêter")).toBe(true)
  patch({ progress: [{ ...running, state: "paused" }] })
  expect(disabled("Reprendre")).toBe(true)
  patch({ progress: [] })
  expect(disabled("Lancer")).toBe(false)
  expect(screen.queryByText("Rétablir l’accès")).toBeNull()
  expect(screen.getByText(/confirmez l’accès au dépôt/u)).toBeDefined()
  expect(disabled("Modifier le ticket")).toBe(false)
  patch({ worktreesAvailable: true })
  expect(screen.queryByText(/confirmez l’accès au dépôt/u)).toBeNull()
  expect(disabled("Lancer")).toBe(false)
  expect(board.act).not.toHaveBeenCalled()
  click("Lancer")
  expect(board.act).toHaveBeenCalledWith(second.id, "start")
})

test("a queued next step explains branch release without guessing the reason for the wait", () => {
  const detail = "En attente de la libération du worktree de Lin."
  const queued: TicketProgress = {
    ...decision,
    state: "ready",
    phase: "Tests",
    agent: null,
    detail,
    steps: [
      { label: "Développement", state: "done", attempt: 1, evidence: "Code prêt" },
      { label: "Tests", state: "ready", attempt: 0, evidence: "" },
    ],
  }
  const { board, patch } = fixture({ progress: [queued] })
  const help = "Pourquoi cette attente ?"
  const ui = render(<Inspector board={board} />)
  expect(screen.queryByText(help)).toBeNull()
  patch({ worktreesAvailable: true })
  expect(screen.getByText(detail)).toBeDefined()
  fireEvent.click(screen.getByText(help))
  expect(screen.getByText(/la libération de son worktree/u)).toBeDefined()
  ui.rerender(<Overview board={board} onInspect={mock((): void => undefined)} />)
  expect(screen.getByText(help)).toBeDefined()
  expect(screen.getByTitle(detail)).toBeDefined()
  patch({ progress: [] })
  expect(screen.queryByText(help)).toBeNull()
  expect(board.act).not.toHaveBeenCalled()
})

test("an existing ticket is selected without starting work, then updated with the original version", () => {
  const { board } = fixture()
  render(<Inspector board={board} />)
  add("Choisir un ticket existant")
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Recherche/u }))
  expect(board.view.get().selected).toBe("143")
  click("Modifier le ticket")
  type("Titre", "Recherche avancée")
  click("Enregistrer")
  expect(board.update).toHaveBeenCalledWith({ ...second, title: "Recherche avancée" })
  expect(board.act).not.toHaveBeenCalled()
})

test("a draft survives an edit conflict and cannot overwrite a newer ticket", () => {
  const { board, patch } = fixture({ source: { kind: "github", repo: "atlas/mobile" } })
  render(<Inspector board={board} />)
  click("Modifier le ticket")
  type("Description", "Garder les deux versions")
  patch({ tickets: [{ ...first, version: "v2" }] })
  expect(screen.getByDisplayValue("Garder les deux versions")).toBeDefined()
  expect(disabled("Enregistrer sur GitHub")).toBe(true)
  expect(board.update).not.toHaveBeenCalled()
})

test("a batch requires eligible open tickets, explicit launch and confirmed protection", () => {
  const closed = { ...second, id: "144", title: "Livré", state: "closed" } as const
  const { board, patch } = fixture({
    progress: [],
    tickets: [first, second, closed],
    protectedSession: null,
  })
  render(<Overview board={board} />)
  add("Préparer un lot")
  const choices = screen.getAllByRole("checkbox")
  expect(choices).toHaveLength(2)
  for (const choice of choices) fireEvent.click(choice)
  expect(disabled("Lancer 2 tickets")).toBe(true)
  const protectedSession = { status: "protected", reason: "", chatId: "local" } as const
  patch({ protectedSession, worktreesAvailable: false })
  expect(disabled("Lancer 2 tickets")).toBe(false)
  patch({ tickets: [first, { ...second, version: "v2" }] })
  expect(disabled("Lancer 2 tickets")).toBe(true)
  patch({ tickets: [first, second] })
  expect(board.startBatch).not.toHaveBeenCalled()
  click("Lancer 2 tickets")
  expect(board.startBatch).toHaveBeenCalledWith(["142", "143"])
})

test("inspector exposes evidence, scoped decisions, history and opt-in draft insertion", () => {
  const { board } = fixture()
  const overview = mock((): void => undefined)
  render(<Inspector board={board} onOverview={overview} />)
  expect(screen.getByText("Révision approuvable")).toBeDefined()
  click("Valider")
  expect(board.act).toHaveBeenCalledWith("142", "approve")
  click("Demander une correction")
  type("Correction demandée", "Garder les deux versions")
  click("Envoyer")
  expect(board.act).toHaveBeenCalledWith("142", "correct", "Garder les deux versions")
  fireEvent.click(screen.getByRole("tab", { name: "Activité" }))
  expect(screen.getByText("Premier passage")).toBeDefined()
  expect(board.insertSummary).not.toHaveBeenCalled()
  click("Insérer dans le brouillon")
  expect(board.insertSummary).toHaveBeenCalledTimes(1)
  click("Ouvrir le suivi")
  expect(overview).toHaveBeenCalledTimes(1)
})

test("the decision shows readable evidence and keeps session identifiers behind a button", () => {
  const agent = "01a26c4a-0f87-7123-981e-ddb06e1b7cf2"
  const turn = "01a26c4a-1a60-7af3-a244-3a944edb4cc3"
  const detail = "## Périmètre\n**Vérifier** · " + turn
  const evidence = "v2 · " + detail
  const steps = [{ label: decision.phase, state: decision.state, attempt: 2, evidence }]
  const { board } = fixture({ progress: [{ ...decision, agent, detail, steps }] })
  render(<Inspector board={board} />)
  expect(screen.getByRole("tabpanel").textContent).not.toContain(agent)
  expect(screen.getByRole("tabpanel").textContent).not.toContain(turn)
  expect(screen.getByRole("heading", { name: "Périmètre" })).toBeDefined()
  click("Demander une correction")
  expect(screen.getByRole("dialog").textContent).toContain("Analyste")
})

test("steering names the child and refuses a superseded attempt", () => {
  const { board, patch } = fixture({ selected: "143" })
  render(<Inspector board={board} />)
  click("Préciser à l’agent")
  expect(screen.getByRole("dialog").textContent).toContain("Lin · Tests · passage 1")
  type("Précision", "Tester le clavier")
  patch({ progress: [{ ...running, revision: 6, agentId: "other" }] })
  expect(disabled("Envoyer")).toBe(true)
  click("Annuler")
  click("Préciser à l’agent")
  type("Précision", "Tester le clavier")
  click("Envoyer")
  expect(board.act).toHaveBeenCalledWith("143", "steer", "Tester le clavier")
  click("Pause")
  expect(board.act).toHaveBeenCalledWith("143", "pause")
  patch({ progress: [{ ...running, state: "paused" }] })
  click("Reprendre")
  expect(board.act).toHaveBeenCalledWith("143", "resume")
  click("Arrêter")
  click("Confirmer l’arrêt")
  expect(board.act).toHaveBeenCalledWith("143", "stop")
})

test("project settings validate the repository, clamp the budget, cancel and reset on project changes", () => {
  const { board, patch } = fixture({ concurrency: 11 })
  render(<TrackerSettings board={board} />)
  fireEvent.click(screen.getByRole("radio", { name: "GitHub Issues" }))
  type("Dépôt GitHub", "invalide")
  expect(disabled("Enregistrer")).toBe(true)
  type("Dépôt GitHub", "atlas/mobile")
  click("Augmenter le nombre de tâches")
  expect(disabled("Augmenter le nombre de tâches")).toBe(true)
  click("Enregistrer")
  expect(board.configure).toHaveBeenCalledWith({ kind: "github", repo: "atlas/mobile" }, 12)
  click("Annuler")
  expect(screen.queryByLabelText("Dépôt GitHub")).toBeNull()
  patch({ project: "Second", concurrency: 1 })
  expect(disabled("Réduire le nombre de tâches")).toBe(true)
  fireEvent.click(screen.getByRole("radio", { name: "Markdown" }))
  click("Enregistrer")
  expect(board.configure).toHaveBeenCalledWith({ kind: "markdown" }, 1)
})

test("an uncertain GitHub write keeps the draft and prevents an immediate second submission", () => {
  const { board, patch } = fixture({ source: { kind: "github", repo: "atlas/mobile" } })
  board.create.mockImplementation(() => {
    board.view.set({ ...board.view.get(), busy: true })
  })
  render(<Overview board={board} />)
  add("Nouveau ticket")
  type("Titre", "Synchronisation")
  type("Description", "Deux appareils")
  click("Créer sur GitHub")
  expect(disabled("Créer sur GitHub")).toBe(true)
  patch({
    busy: false,
    error: "Écriture non confirmée. Vérifiez la source avant une nouvelle demande.",
  })
  expect(screen.getByDisplayValue("Deux appareils")).toBeDefined()
  expect(disabled("Créer sur GitHub")).toBe(true)
  expect(board.create).toHaveBeenCalledTimes(1)
})
