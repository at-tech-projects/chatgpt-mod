import { writable, type TrackerTicket } from "@chatgpt-mod/sdk"
import { render } from "@testing-library/react"

import type { Board, TicketProgress, TicketState, TrackingView } from "../../src/tracking/board.ts"
import { Inspector, Overview } from "../../src/views/index.tsx"
import { TrackerSettings } from "../../src/views/settings/tracker.tsx"
import { AgentView } from "../../src/views/tracking/agent.tsx"
import { Digest } from "../../src/views/tracking/root-summary.tsx"

const stages = ["Spécification", "Développement", "Tests", "Revue"]
const example = (
  id: string,
  title: string,
  state: TicketState,
  phase: string,
  agent: string | null,
  detail: string,
) => {
  const ticket: TrackerTicket = {
    id,
    title,
    body: "Retrouver le dernier brouillon lors de la reconnexion.",
    state: "open",
    version: "1",
  }
  const progress: TicketProgress = {
    id,
    ticketVersion: ticket.version,
    state,
    phase,
    agent,
    ...(state === "active" ? { agentId: "worker-" + id, jobId: id } : {}),
    detail,
    history: [detail],
    steps: stages.map((label, i) => ({
      label,
      agentId: "worker-" + id,
      jobId: id,
      state: i < stages.indexOf(phase) ? "done" : label === phase ? state : "ready",
      attempt: 1,
      evidence: label === phase ? detail : "",
    })),
  }
  return { ticket, progress }
}

const examples = [
  example("142", "Brouillons hors ligne", "active", "Tests", "Ada", "18 tests réussis sur 24"),
  example(
    "143",
    "Recherche dans les projets",
    "waiting",
    "Spécification",
    "Lin",
    "Validation requise",
  ),
  example("144", "Raccourcis clavier", "active", "Développement", "Maya", "Ajout des raccourcis"),
  example("145", "Export Markdown", "blocked", "Revue", "Noé", "Conflit de versions"),
  example("146", "Filtres de la barre latérale", "ready", "", null, "En file d’attente"),
  example("147", "Synchronisation des onglets", "done", "Revue", "Camille", "Revue approuvée"),
]

const noop = (): void => undefined
export const board: Board = {
  view: writable<TrackingView>({
    projectId: "project-demo",
    project: "Atlas",
    source: { kind: "sqlite" },
    protectedSession: { status: "protected", chatId: "A", reason: "" },
    tickets: examples.map((item) => item.ticket),
    progress: examples.map((item) => item.progress),
    selected: "142",
    busy: false,
    error: "",
    more: false,
    concurrency: 3,
    summary: "6 tickets suivis",
  }),
  select: noop,
  openAgent: noop,
  refresh: noop,
  loadMore: noop,
  create: noop,
  update: noop,
  configure: noop,
  protect: noop,
  act: noop,
  startBatch: noop,
  insertSummary: noop,
}

const blocked: Board = {
  ...board,
  view: writable<TrackingView>({
    ...board.view.get(),
    protectedSession: {
      status: "blocked",
      chatId: "A",
      reason: "Codex peut encore autoriser l’agent principal à modifier vos fichiers.",
    },
    worktreesAvailable: false,
    tickets: examples.slice(0, 3).map((item) => item.ticket),
    progress: [],
    summary: "",
  }),
}

export const snapshot = (
  which: "inspector" | "blocked" | "list" | "settings" | "agent" | "digest",
) => {
  if (which === "agent")
    render(
      <AgentView
        board={board}
        onReturn={noop}
        focus={{
          chatId: "A",
          source: "sqlite",
          ticketVersion: "1",
          projectId: "project-demo",
          jobId: "142",
          ticketId: "142",
          agentId: "worker-142",
          phase: "Tests",
          attempt: 1,
          title: "Brouillons hors ligne",
        }}
        live={{
          status: "ready",
          items: [
            {
              id: "1",
              kind: "message",
              text: "Je vérifie la récupération du brouillon après reconnexion.",
            },
            { id: "2", kind: "command", text: "bun test", status: "inProgress" },
          ],
        }}
      />,
    )
  if (which === "digest")
    render(
      <div style={{ width: 540 }}>
        <Digest board={board} chatId="A" open={noop} />
      </div>,
    )
  if (which === "inspector" || which === "blocked")
    render(
      <div style={{ width: 358 }}>
        <Inspector board={which === "blocked" ? blocked : board} onOverview={noop} />
      </div>,
    )
  if (which === "list") {
    const view = writable(board.view.get())
    const select = (selected: string | null) => {
      view.set({ ...view.get(), selected })
    }
    render(<Overview board={{ ...board, view, select }} onInspect={noop} />)
  }
  if (which === "settings")
    render(
      <div style={{ width: 660, margin: "24px auto" }}>
        <TrackerSettings board={board} />
      </div>,
    )
}

export const guardSnapshot = () => {
  const local: Board = {
    ...blocked,
    localGuard: { create: noop, resume: noop },
    view: writable<TrackingView>({
      ...blocked.view.get(),
      worktreesAvailable: true,
      protectedSession: {
        status: "blocked",
        chatId: "A",
        reason: "Contrôle local absent ou non vérifié. Ce chat garde ses permissions.",
      },
    }),
  }
  const active: Board = {
    ...board,
    view: writable<TrackingView>({
      ...board.view.get(),
      worktreesAvailable: true,
      protectedSession: {
        status: "guarded",
        chatId: "B",
        reason: "Seule la création d’agents est autorisée parmi les outils locaux du parent.",
      },
    }),
  }
  const view = render(
    <div style={{ display: "flex", gap: 32, padding: 16 }}>
      <div style={{ width: 358 }}>
        <Inspector board={local} onOverview={noop} />
      </div>
      <div style={{ width: 358 }}>
        <Inspector board={active} onOverview={noop} />
      </div>
    </div>,
  )
  view.getByText("Session distincte avec contrôle local").click()
}

export const projectSnapshot = () => {
  const view = writable<TrackingView>({
    ...board.view.get(),
    protectedSession: null,
    library: {
      revision: 1,
      history: [],
      book: {
        entries: [
          {
            id: "146",
            hidden: false,
            links: { dependencies: ["143"], parent: "142", files: [], related: [] },
          },
        ],
        sessions: [],
        claims: [],
      },
    },
  })
  render(
    <div style={{ height: 760 }}>
      <Overview dashboard board={{ ...board, view, projectOnly: true }} />
    </div>,
  )
}
