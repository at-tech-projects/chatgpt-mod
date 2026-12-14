import { afterAll, afterEach, expect, mock, test } from "bun:test"

import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { Board, TicketProgress, TrackingView } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { writable } = await import("@chatgpt-mod/sdk")
const { cleanup, fireEvent, render, screen, within } = await import("@testing-library/react")
const { Inspector, Summary } = await import("../../src/views/index.tsx")
const { plainText, proofBody, rawProof } = await import("../../src/progress/proof.ts")
afterEach(cleanup)
afterAll(() => GlobalRegistrator.unregister())

const ticket = (id: string, title: string): TrackerTicket => ({
  id,
  title,
  body: "",
  state: "open",
  version: "v1",
})
const specification: TicketProgress = {
  id: "1",
  phase: "Spécification",
  state: "waiting",
  agent: "Ada",
  detail: "",
  history: [],
  steps: [{ label: "Spécification", state: "waiting", attempt: 1, evidence: "v1" }],
}
const question: TicketProgress = {
  ...specification,
  id: "2",
  questions: [
    {
      taskId: "spec",
      agentId: "child",
      jobId: "run/spec/1",
      attempt: 1,
      question: "Faut-il arrondir au centime ?",
      context: "",
      scopeChange: false,
    },
  ],
}

const boardOf = (progress: TicketProgress[], tickets: TrackerTicket[], selected: string) => {
  const view = writable<TrackingView>({
    projectId: "project",
    project: "Atlas",
    source: { kind: "sqlite" },
    tickets,
    progress,
    selected,
    protectedSession: { status: "protected", chatId: "local", reason: "" },
    busy: false,
    error: "",
    more: false,
    concurrency: 2,
    summary: "",
  })
  return {
    view,
    select: (id: string | null) => {
      view.set({ ...view.get(), selected: id })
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
}

test("a specification to validate and an agent question have distinct statuses", () => {
  const tickets = [ticket("1", "Devis"), ticket("2", "Tarif")]
  const board = boardOf([specification, question], tickets, "1")
  render(<Summary board={board} onOpen={mock((): void => undefined)} />)
  expect(screen.getByRole("button", { name: "1 à valider · 1 question" })).toBeDefined()
  cleanup()
  render(<Inspector board={board} />)
  const status = () =>
    screen
      .getAllByRole("status")
      .map((node) => node.textContent)
      .join(" | ")
  expect(status()).toContain("Spécification à valider")
  expect(screen.getByRole("tabpanel").textContent).toContain("#2 TarifQuestion en attente")
  fireEvent.click(screen.getByRole("button", { name: /#2 Tarif/u }))
  expect(status()).toContain("Question en attente")
  expect(screen.getByRole("tabpanel").textContent).not.toContain("Décision requise")
})

test("raw statuses and host codes read as sentences, the raw value stays available", () => {
  const failed = { text: "failed", turnId: "turn-2" }
  expect(proofBody(failed)).toBe("Le tour a échoué chez le fournisseur du modèle.")
  expect(rawProof(failed)).toBe("failed · turn-2")
  const provider = {
    text: "upstream 529 overloaded",
    turnId: "turn-3",
    turnStatus: "failed",
  } as const
  expect(proofBody(provider)).toBe("Le tour a échoué chez le fournisseur du modèle.")
  expect(rawProof(provider)).toBe("upstream 529 overloaded · turn-3")
  expect(plainText("interrupted")).toBe("Le tour a été interrompu avant sa fin.")
  expect(plainText("Worktree · Conflict")).toContain("ne se combinent pas avec la branche")
  expect(plainText("Worktree · Nouveau")).toBe("La copie de travail a refusé l’opération.")
  expect(plainText("Rapport de revue incomplet.")).toBe("Rapport de revue incomplet.")
})

const failed: TicketProgress = {
  id: "7",
  phase: "Développement",
  state: "blocked",
  agent: null,
  detail: "Worktree · Conflict",
  displayDetail: plainText("Worktree · Conflict"),
  history: ["Développement · essai 1 · échec · failed · turn-2"],
  steps: [
    {
      label: "Développement",
      state: "blocked",
      attempt: 1,
      proof: { text: "failed", turnId: "turn-2", turnStatus: "failed" },
      evidence: "failed · turn-2",
    },
    { label: "Tests", state: "ready", attempt: 0, evidence: "" },
  ],
  saves: [
    {
      revision: "4f2a9c1e7b3d5a6f8e0c2b4d6a8f0e1c3b5d7a9f",
      attempt: 1,
      paths: ["src/devis.js", "src/devis.test.js"],
      total: 2,
      state: "pending",
      pending: true,
      choice: "restore",
    },
  ],
}

test("a failed step explains itself and keeps its saves out of the sticky actions", () => {
  render(<Inspector board={boardOf([failed], [ticket("7", "Devis")], "7")} />)
  const panel = screen.getByRole("tabpanel")
  expect(panel.textContent).toContain("Le tour a échoué chez le fournisseur du modèle.")
  expect(panel.textContent).toContain("ne se combinent pas avec la branche du ticket")
  expect(panel.textContent).not.toMatch(/failed|Worktree ·/u)
  const saves = screen.getByRole("region", { name: "Modifications conservées" })
  const actions = screen.getByRole("group", { name: "Actions pour #7 Devis" })
  const footer = actions.parentElement
  expect(footer?.style.position).toBe("sticky")
  expect(footer?.contains(saves)).toBe(false)
  // The saves come after the steps in the flow, before the actions.
  const steps = screen.getByRole("list", { name: "Étapes" })
  expect(steps.compareDocumentPosition(saves) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Détails techniques" }))
  const details = within(screen.getByRole("dialog"))
  expect(details.getByText("failed · turn-2")).toBeDefined()
  expect(details.getByText("Worktree · Conflict")).toBeDefined()
})
