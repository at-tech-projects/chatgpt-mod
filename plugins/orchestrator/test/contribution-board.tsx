import { writable } from "@chatgpt-mod/sdk"
import { render } from "@testing-library/react"

import type { Board, MissionProgress, TicketProgress, TrackingView } from "../src/tracking/board.ts"
import { Inspector, Overview } from "../src/views/index.tsx"

export const scope: MissionProgress = {
  id: "scope",
  label: "Périmètre",
  state: "done",
  attempt: 2,
  proof: { version: "v2", text: "**Conserver le brouillon** jusqu’à la confirmation du serveur." },
  evidence: "v2 · **Conserver le brouillon** jusqu’à la confirmation du serveur.",
}
const quality: MissionProgress = {
  id: "quality",
  label: "Validation",
  state: "active",
  attempt: 1,
  evidence: "",
  agentId: "agent-1",
  jobId: "run/quality/1",
}
const design = {
  ...quality,
  id: "design",
  label: "Expérience",
  agentId: "agent-2",
  jobId: "run/design/1",
}
const phase = "Spécification"
export const progress: TicketProgress = {
  id: "142",
  ticketVersion: "1",
  state: "active",
  agent: null,
  phase,
  contributions: { received: 1, total: 4 },
  detail: "Tentative 1",
  history: [],
  steps: [
    { label: phase, state: "active", attempt: 0, evidence: "" },
    { label: "Développement", state: "ready", attempt: 0, evidence: "" },
    { label: "Tests", state: "ready", attempt: 0, evidence: "" },
    { label: "Revue", state: "ready", attempt: 0, evidence: "" },
  ],
  missions: [
    scope,
    quality,
    design,
    { id: "risks", label: "Risques", state: "ready", attempt: 0, evidence: "" },
  ],
}

export const ticket = {
  id: progress.id,
  title: "Brouillons hors ligne",
  body: "",
  version: "1",
  state: "open",
} as const

const noop = (): void => undefined

export const contributionBoard = () => {
  const view = writable<TrackingView>({
    projectId: "project",
    project: "Atlas",
    source: { kind: "sqlite" },
    tickets: [ticket],
    progress: [progress],
    selected: null,
    protectedSession: { status: "protected", chatId: "parent", reason: "" },
    busy: false,
    error: "",
    more: false,
    concurrency: 2,
    summary: "",
  })
  return {
    view,
    select: (selected: string | null) => {
      view.set({ ...view.get(), selected })
    },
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
  } satisfies Board
}

export const snapshot = () => {
  const board = contributionBoard()
  const ui = render(
    <div style={{ display: "grid", gridTemplateColumns: "358px minmax(0, 1fr)", gap: 16 }}>
      <Inspector board={board} />
      <Overview board={board} onInspect={noop} />
    </div>,
  )
  ui.getByRole("button", { name: "Preuve v2 · Périmètre" }).click()
  ui.getByRole("button", { name: "Déplier #142" }).click()
}
