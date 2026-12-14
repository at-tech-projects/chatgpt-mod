import { writable } from "@chatgpt-mod/sdk"
import { render } from "@testing-library/react"

import type { Board, TicketProgress, TrackingView } from "../src/tracking/board.ts"
import { Inspector } from "../src/views/index.tsx"

// A development turn that failed at the provider and left three files without a commit.
const progress: TicketProgress = {
  id: "7",
  ticketVersion: "1",
  state: "blocked",
  agent: null,
  phase: "Développement",
  detail: "Le tour a échoué chez le fournisseur du modèle.",
  history: ["Développement · essai 1 · échec · failed · turn-2"],
  steps: [
    {
      label: "Spécification",
      state: "done",
      attempt: 1,
      proof: { text: "Calculer le devis à partir du tarif journalier.", version: "v1" },
      evidence: "v1 · Calculer le devis à partir du tarif journalier.",
    },
    {
      label: "Développement",
      state: "blocked",
      attempt: 1,
      proof: { text: "failed", turnId: "turn-2" },
      evidence: "failed · turn-2",
    },
    { label: "Tests", state: "ready", attempt: 0, evidence: "" },
    { label: "Revue", state: "ready", attempt: 0, evidence: "" },
  ],
  saves: [
    {
      revision: "4f2a9c1e7b3d5a6f8e0c2b4d6a8f0e1c3b5d7a9f",
      attempt: 1,
      paths: ["src/devis.js", "src/devis.test.js", "src/tarif.js"],
      total: 3,
      state: "pending",
      pending: true,
      choice: "restore",
    },
  ],
}

const ticket = {
  id: "7",
  title: "Calculer le devis d’une location",
  body: "Calculer le prix total d’une location à partir du tarif journalier et de la remise.",
  version: "1",
  state: "open",
} as const

const noop = (): void => undefined

export const failedSnapshot = () => {
  const view = writable<TrackingView>({
    projectId: "project",
    project: "Atlas",
    source: { kind: "sqlite" },
    tickets: [ticket],
    progress: [progress],
    selected: "7",
    protectedSession: { status: "protected", chatId: "parent", reason: "" },
    busy: false,
    error: "",
    more: false,
    concurrency: 2,
    summary: "",
  })
  const board = {
    view,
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
  } satisfies Board
  // The real side panel scrolls. Show its end, where the saves met the step list.
  const ui = render(
    <div style={{ height: 420 }}>
      <Inspector board={board} />
    </div>,
  )
  const pane = ui.getByRole("region", { name: "Inspecteur" })
  pane.scrollTop = pane.scrollHeight
}
