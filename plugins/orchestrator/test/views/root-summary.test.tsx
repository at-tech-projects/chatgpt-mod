import { afterAll, afterEach, expect, mock, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { Board, TicketProgress, TicketState, TrackingView } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { writable } = await import("@chatgpt-mod/sdk")
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react")
const { Digest } = await import("../../src/views/tracking/root-summary.tsx")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const noop = (): void => undefined
const report = "Rapport technique ".repeat(100)
const progress = (id: string, state: TicketState): TicketProgress => ({
  id,
  state,
  phase: "Revue",
  agent: null,
  history: [],
  detail: state === "blocked" ? "Conflit de versions" : report,
  steps: [{ label: "Revue", state, attempt: 1, evidence: report }],
})
const ticket = (id: string, title = "Sujet " + id) => ({
  id,
  title,
  version: "1",
  state: "open" as const,
  body: "Description du sujet " + id,
})
const button = (name: string) => screen.getByRole("button", { name })
const press = (name: string) => {
  fireEvent.click(button(name))
}
const expand = "Déplier le pilotage"

const setup = (change: Partial<TrackingView>, reply = "") => {
  const view = writable<TrackingView>({
    projectId: "atlas",
    project: "Atlas",
    source: { kind: "sqlite" },
    protectedSession: { status: "guarded", chatId: "root", reason: "" },
    tickets: [],
    progress: [],
    selected: null,
    concurrency: 2,
    more: false,
    busy: false,
    error: "",
    summary: "",
    ...change,
  })
  const patch = (update: Partial<TrackingView>) => {
    act(() => {
      view.set({ ...view.get(), ...update })
    })
  }
  const board = {
    view,
    act: mock(noop),
    select: (selected: string | null) => {
      patch({ selected })
    },
    configure: noop,
    refresh: noop,
    loadMore: mock(noop),
    startBatch: noop,
    protect: noop,
    insertSummary: noop,
    create: noop,
    update: noop,
  } satisfies Board
  const open = mock(noop)
  render(<Digest board={board} chatId="root" open={open} reply={reply} />)
  return { board, open, patch }
}

test("decisions lead the rollup while a manual selection owns commands across updates", () => {
  const { board, patch } = setup({
    tickets: ["1", "2", "3", "4"].map((id) => ticket(id)),
    progress: [
      progress("1", "done"),
      progress("2", "blocked"),
      progress("3", "active"),
      progress("4", "waiting"),
    ],
  })
  expect(button(expand).textContent).toContain("4 tickets")
  expect(button(expand).textContent).toContain("1 à valider · 1 bloqué · 1 en cours · 1 terminé")
  expect(screen.queryByText("#4 Sujet 4")).toBeNull()
  press(expand)
  expect(screen.getByText("#4 Sujet 4")).toBeDefined()
  expect(button("Valider")).toBeDefined()
  press("Choisir un ticket")
  fireEvent.click(within(screen.getByRole("dialog")).getByText("#2 Sujet 2"))
  patch({
    progress: [progress("2", "blocked"), progress("3", "waiting"), progress("4", "waiting")],
  })
  expect(screen.getByText("Conflit de versions")).toBeDefined()
  expect(screen.queryByText("Valider")).toBeNull()
  press("Reprendre")
  expect(board.act).toHaveBeenCalledWith("2", "resume")
})

test("a completed ticket keeps evidence out of the bar and opens its own sheet independently of overview", () => {
  const title = "Exporter " + "x".repeat(300)
  const { open } = setup({
    tickets: [ticket("7", title)],
    progress: [progress("7", "done")],
    selected: "7",
  })
  expect(button(expand).textContent).toContain("Terminé")
  expect(screen.getByTitle("#7 " + title)).toBeDefined()
  press(expand)
  expect(screen.getByText("1 étape validée")).toBeDefined()
  expect(screen.queryByText(/Rapport technique/u)).toBeNull()
  press("Voir la fiche")
  const sheet = within(screen.getByRole("dialog", { name: "Fiche du ticket" }))
  expect(sheet.getByText("#7 " + title)).toBeDefined()
  expect(sheet.getByText("Description du sujet 7")).toBeDefined()
  expect(open).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  press("Vue d’ensemble")
  expect(open).toHaveBeenCalledWith(true)
})

test("an empty root allows creation and never targets a missing ticket", () => {
  setup({}, "Un nouveau sujet")
  expect(button(expand).textContent).toContain("Aucun ticket")
  press(expand)
  expect(button("Créer depuis la réponse")).toBeDefined()
  expect(screen.queryByText("Choisir un ticket")).toBeNull()
  expect(screen.queryByText("Ajouter au ticket")).toBeNull()
  expect(screen.queryByText("Voir la fiche")).toBeNull()
})

test("a partial page with an ambiguous reply requires a choice and keeps the list out of the composer", () => {
  const { board } = setup(
    { tickets: Array.from({ length: 80 }, (_, i) => ticket(String(i))), more: true },
    "Comparer #2 et #3",
  )
  expect(button(expand).textContent).toContain("80 tickets chargés")
  press(expand)
  expect(screen.queryByText("Lancer")).toBeNull()
  expect(screen.queryByText("#79 Sujet 79")).toBeNull()
  press("Choisir un ticket")
  press("Charger plus de tickets")
  expect(board.loadMore).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText("#79 Sujet 79"))
  press("Lancer")
  expect(board.act).toHaveBeenCalledWith("79", "start")
})

test("the sheet stays on the requested ticket while selection changes behind it", () => {
  const { patch } = setup(
    { tickets: [ticket("1"), ticket("2")], selected: "2" },
    "Proposition pour #1",
  )
  press(expand)
  press("Voir la fiche")
  patch({ selected: "1" })
  const sheet = within(screen.getByRole("dialog", { name: "Fiche du ticket" }))
  expect(sheet.getByText("#2 Sujet 2")).toBeDefined()
  expect(sheet.queryByText("#1 Sujet 1")).toBeNull()
})

test("prerequisites count as blockers and archived tickets stay out of the rollup", () => {
  const links = { parent: null, dependencies: [], related: [], files: [] }
  setup({
    tickets: [ticket("1"), ticket("2"), ticket("3")],
    library: {
      revision: 1,
      history: [],
      book: {
        claims: [],
        sessions: [],
        entries: [
          { id: "2", hidden: false, links: { ...links, dependencies: ["1"] } },
          { id: "3", hidden: true, links },
        ],
      },
    },
  })
  expect(button(expand).textContent).toContain("2 tickets")
  expect(button(expand).textContent).toContain("1 bloqué · 1 en attente")
  press(expand)
  expect(screen.getByText("Bloqué par Sujet 1")).toBeDefined()
  expect(button("Lancer")).toHaveProperty("disabled", true)
})

test("the summary separates closed issues from reviewed work", () => {
  setup({
    tickets: [ticket("1"), { ...ticket("2"), state: "closed" }],
    progress: [progress("1", "done")],
  })
  expect(button(expand).textContent).toContain("1 terminé · 1 fermé")
})
