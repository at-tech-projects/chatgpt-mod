import { afterAll, afterEach, expect, mock, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { TicketProgress, TrackingView } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react")
const { Inspector, Overview } = await import("../../src/views/index.tsx")
const { contributionBoard, progress, scope, ticket } = await import("../contribution-board.tsx")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const fixture = () => {
  const base = contributionBoard()
  const board = { ...base, act: mock(base.act), openAgent: mock(base.openAgent) }
  const patch = (change: Partial<TrackingView>) => {
    act(() => {
      board.view.set({ ...board.view.get(), ...change })
    })
  }
  const update = (change: Partial<TicketProgress>) => {
    patch({ progress: [{ ...progress, ...change }] })
  }
  return { board, patch, update }
}

const button = (name: string | RegExp) => screen.getByRole("button", { name })
const click = (name: string | RegExp) => fireEvent.click(button(name))
const disabled = (name: string) => button(name).hasAttribute("disabled")
const note = (value: string) =>
  fireEvent.change(screen.getByLabelText("Correction demandée"), { target: { value } })
const request = "Redemander une contribution · Périmètre"
const open = "Voir l’agent · Expérience"
const label = progress.phase
const waiting: TicketProgress = {
  ...progress,
  state: "waiting",
  contributions: undefined,
  agent: "Ada",
  detail: "Synthèse",
  steps: [
    {
      label,
      attempt: 1,
      state: "waiting",
      proof: { version: "v1", text: "Synthèse" },
      evidence: "v1 · Synthèse",
    },
  ],
  missions: [scope],
}

test("the list, expanded step and ticket picker reflect the same contribution count", () => {
  const { board, update, patch } = fixture()
  const ui = render(<Overview board={board} />)
  expect(button(/Brouillons hors ligne/u).textContent).toContain("1/4 contributions")
  click("Déplier #142")
  expect(screen.getByRole("img", { name: "Contributions reçues · 1/4" })).toBeDefined()
  click("Replier #142")
  update(waiting)
  expect(screen.getByRole("img", { name: "Contributions reçues · 1/1" })).toBeDefined()
  patch({ more: true })
  ui.rerender(<Inspector board={board} />)
  expect(button(/Brouillons hors ligne/u).textContent).toContain("1/1")
  expect(button(/^Contributions reçues/u).textContent).toContain("1/1")
  update({ missions: [], detail: "" })
  expect(screen.queryByText(/Contributions reçues/u)).toBeNull()
  expect(screen.queryByRole("list", { name: "Spécialistes" })).toBeNull()
})

test("specialist proofs use the versioned disclosure and keep raw references in technical details", () => {
  const { board, update } = fixture()
  const turn = "01a26c4a-1a60-7af3-a244-3a944edb4cc3"
  const evidence = scope.evidence + " · " + turn
  update({ ...waiting, missions: [{ ...scope, evidence }] })
  render(<Inspector board={board} />)
  expect(screen.getByText("Synthèse")).toBeDefined()
  expect(screen.getByText("Passage 2")).toBeDefined()
  const proof = button("Preuve v2 · Périmètre")
  proof.focus()
  fireEvent.click(proof)
  expect(document.activeElement).toBe(proof)
  expect(screen.getByText("Conserver le brouillon").tagName).toBe("STRONG")
  expect(screen.getByRole("tabpanel").textContent).not.toContain(turn)
  click(/Contributions reçues/u)
  expect(screen.queryByText("Conserver le brouillon")).toBeNull()
  expect(screen.getByText("Synthèse")).toBeDefined()
  click("Détails techniques")
  expect(within(screen.getByRole("dialog")).getByText(evidence)).toBeDefined()
  expect(board.act).not.toHaveBeenCalled()
})

test("agent navigation selects exactly one active specialist while pause and stop target the ticket", () => {
  const { board, update } = fixture()
  render(<Inspector board={board} />)
  expect(screen.getAllByRole("button", { name: /Voir l’agent/u })).toHaveLength(2)
  expect(screen.queryByText("1/4 contributions")).toBeNull()
  expect(button(/Contributions reçues/u).textContent).toContain("1/4")
  click(open)
  expect(board.openAgent).toHaveBeenCalledWith(progress.id, "design")
  click("Voir l’agent · Validation")
  expect(board.openAgent).toHaveBeenCalledWith(progress.id, "quality")
  update({ agent: "Spécialistes" })
  expect(screen.queryByText("Préciser à l’agent")).toBeNull()
  click("Pause")
  expect(board.act).toHaveBeenCalledWith(progress.id, "pause")
  click("Arrêter")
  click("Confirmer l’arrêt")
  expect(board.act).toHaveBeenCalledWith(progress.id, "stop")
})

test("a missing job never opens another agent and closed tickets cannot request work", () => {
  const { board, update, patch } = fixture()
  const incomplete = { ...scope, id: "design", label: "Expérience", agentId: "agent-2" }
  update({ missions: [scope, { ...incomplete, state: "active", evidence: "" }] })
  render(<Inspector board={board} />)
  expect(screen.queryByText("Voir l’agent")).toBeNull()
  click(request)
  note("Revoir les limites")
  patch({ tickets: [{ ...ticket, state: "closed" }] })
  expect(disabled("Envoyer")).toBe(true)
  click("Annuler")
  expect(disabled(request)).toBe(true)
  expect(board.act).not.toHaveBeenCalled()
})

test("completed and failed missions require an explicit, trimmed note addressed to their own attempt", () => {
  const { board, update } = fixture()
  render(<Inspector board={board} />)
  expect(screen.getAllByRole("button", { name: /Redemander/u })).toHaveLength(1)
  click(request)
  expect(screen.getByRole("dialog").textContent).toContain("Périmètre · Spécification · passage 2")
  note("   ")
  expect(disabled("Envoyer")).toBe(true)
  click("Envoyer")
  expect(board.act).not.toHaveBeenCalled()
  note("  Vérifier la reconnexion  ")
  click("Envoyer")
  expect(board.act).toHaveBeenCalledWith(progress.id, "correct", "Vérifier la reconnexion", "scope")
  const failed = {
    ...scope,
    id: "risks",
    label: "Risques",
    state: "blocked",
    evidence: "Échec",
  } as const
  update({
    state: "blocked",
    detail: "Échec",
    missions: [scope, failed],
    steps: [{ label, attempt: 0, state: "blocked", evidence: "" }],
  })
  expect(button(/Contributions reçues/u).textContent).toContain("1/2")
  expect(screen.queryByText("Demander une correction")).toBeNull()
  click("Redemander une contribution · Risques")
  note("Revoir le conflit")
  click("Envoyer")
  expect(board.act).toHaveBeenCalledWith(progress.id, "correct", "Revoir le conflit", "risks")
})

test("the approval window allows a targeted correction until synthesis runs or is approved", () => {
  const { board, update } = fixture()
  update(waiting)
  render(<Inspector board={board} />)
  click(request)
  note("Préciser les limites")
  update({ ...waiting, revision: 3 })
  expect(disabled("Envoyer")).toBe(true)
  click("Annuler")
  click(request)
  note("Réexaminer")
  update({ ...waiting, missions: [{ ...scope, attempt: 3 }] })
  expect(screen.queryByRole("dialog")).toBeNull()
  update({ agent: "Ada", agentId: "main", missions: [scope] })
  expect(button("Préciser à l’agent")).toBeDefined()
  expect(screen.queryByText("Redemander")).toBeNull()
  update({ ...waiting, state: "paused" })
  expect(screen.queryByText("Redemander")).toBeNull()
  update({
    ...waiting,
    phase: "Développement",
    state: "ready",
    steps: [
      {
        label,
        state: "done",
        attempt: 1,
        proof: { version: "v1", text: "Synthèse" },
        evidence: "v1 · Synthèse",
      },
    ],
  })
  expect(screen.queryByText("Redemander")).toBeNull()
  expect(button("Preuve v2 · Périmètre")).toBeDefined()
  expect(board.act).not.toHaveBeenCalled()
})

test("loss of protection blocks navigation, ticket controls and the pending mission request", () => {
  const { board, patch } = fixture()
  render(<Inspector board={board} />)
  click(request)
  note("Vérifier")
  patch({ busy: true })
  expect(disabled("Envoyer")).toBe(true)
  patch({ busy: false, worktreesAvailable: false })
  expect(disabled("Envoyer")).toBe(true)
  patch({ worktreesAvailable: true, protectedSession: null })
  expect(disabled("Envoyer")).toBe(true)
  click("Annuler")
  for (const action of [request, open, "Pause", "Arrêter"]) {
    expect(disabled(action)).toBe(true)
    click(action)
  }
  expect(board.openAgent).not.toHaveBeenCalled()
  expect(board.act).not.toHaveBeenCalled()
})
