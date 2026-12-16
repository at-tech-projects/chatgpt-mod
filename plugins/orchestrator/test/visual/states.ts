import { blank, emptyCatalog } from "../../src/project/catalog.ts"
import type { TrackingView, TicketProgress } from "../../src/tracking/board.ts"
import { board } from "./visual-board.tsx"
export { board }
const base = board.view.get()
const head = "a34c3fa".padEnd(40, "0")
const links = {
  ...blank,
  parent: "143",
  dependencies: ["144"],
  files: [{ name: "exemple.csv", data: "data:application/octet-stream;base64,YWJj" }],
}
const book = { ...emptyCatalog, entries: [{ id: "142", links, hidden: false }] }
const library = { book, revision: 1, history: [] }

const question = (scopeChange: boolean): TicketProgress => {
  const assignment = { agentId: "worker-142", jobId: "142", attempt: 1 }
  const phase = "Développement"
  return {
    id: "142",
    ticketVersion: "1",
    state: "waiting",
    agent: "Ada",
    phase,
    detail: "Décision attendue",
    history: [],
    steps: [{ ...assignment, label: phase, state: "waiting", evidence: "" }],
    questions: [
      {
        ...assignment,
        taskId: "dev",
        scopeChange,
        question: scopeChange
          ? "Faut-il aussi synchroniser les pièces jointes ?"
          : "Quand restaurer le brouillon ?",
        context: "Le chat vient de retrouver sa connexion.",
        dialogue: [
          { prompt: "Quel est le risque ?", reply: "Une version plus récente peut déjà exister." },
        ],
      },
    ],
  }
}
const done = (integrated: boolean): TicketProgress => ({
  id: "142",
  ticketVersion: "1",
  state: "done",
  agent: null,
  phase: "Revue",
  detail: "Revue approuvée",
  history: [],
  steps: [
    {
      label: "Revue",
      state: "done",
      attempt: 1,
      evidence: "Vérifié",
      proof: { text: "Vérifié", version: head },
    },
  ],
  ...(integrated ? { integrated: { head, branch: "main" } } : {}),
})
const withApproval = (p: TicketProgress): TicketProgress =>
  p.id === "143" ? { ...p, approval: "review" } : p
export const states = {
  comparison: { library, progress: [] },
  finding: {
    protectedSession: { status: "guarded", chatId: "A", reason: "" },
    investigation: {
      id: "scan",
      agent: "Ada",
      question: "Où sont conservés les brouillons ?",
      result: "Le stockage local conserve un brouillon par discussion.",
    },
  },
  projectError: { library, protectedSession: null, error: "Chargement du projet impossible." },
  coordination: {
    coordination: "Atlas",
    protectedSession: { status: "guarded", chatId: "A", reason: "Contrôle local actif" },
  },
  queue: { selected: "146" },
  ready: { progress: [], more: true },
  approval: {
    selected: "143",
    progress: base.progress.map(withApproval),
  },
  question: { progress: [question(false)] },
  pendingQuestion: { progress: [question(false)] },
  summary: { progress: [question(false)] },
  scope: { progress: [question(true)] },
  exchange: { progress: [question(false)] },
  integration: { progress: [done(false)] },
  integrated: { progress: [done(true)] },
  editor: { library, progress: [] },
  recovery: {
    protectedSession: null,
    library: {
      ...library,
      book: {
        ...book,
        pending: { id: "142", title: "Brouillons hors ligne", request: "save", links },
      },
    },
  },
  compact: { library, protectedSession: null },
  project: { library, protectedSession: null },
  empty: { library, tickets: [], progress: [], selected: null, protectedSession: null },
  error: { error: "Source des tickets indisponible. Réessayez dans quelques instants." },
  root: { library, protectedSession: { status: "guarded", chatId: "A", reason: "" } },
} satisfies Record<string, Partial<TrackingView>>
