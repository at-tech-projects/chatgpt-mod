import type { SessionThread, SessionTurn } from "@chatgpt-mod/sdk"
export const child = (id: string, patch: Partial<SessionThread> = {}): SessionThread => ({
  id,
  sessionId: "tree-" + id,
  parentThreadId: "A",
  forkedFromId: null,
  projectId: "project",
  name: null,
  cwd: "/project",
  updatedAt: 1,
  model: null,
  reasoningEffort: null,
  agentRole: null,
  agentNickname: null,
  canAcceptDirectInput: true,
  ephemeral: false,
  historyMode: "legacy",
  preview: "",
  status: { type: "idle" },
  turns: [],
  ...patch,
})

export const turn = (id: string): SessionTurn => ({
  id,
  rootTurnId: null,
  status: "inProgress",
  items: [],
  itemsView: "full",
  startedAt: null,
  completedAt: null,
  durationMs: null,
  error: null,
})

export const page = <A>(data: readonly A[]) => ({ data, nextCursor: null, backwardsCursor: null })
export const specification = (objective: string) =>
  JSON.stringify({
    objective,
    scope: "Le ticket courant uniquement.",
    criteria: ["Le scénario décrit est couvert par un test."],
    tasks: ["Réaliser le changement et vérifier le scénario."],
    risks: [],
    openQuestions: [],
  })
export const development = (revision: string) => JSON.stringify({ revision, evidence: "diff a.ts" })
export const checks = (revision: string, exitCode: number): Partial<SessionTurn> => ({
  items: [
    {
      kind: "command",
      id: "cmd",
      command: "bun test",
      status: exitCode === 0 ? "completed" : "failed",
      exitCode,
      output: null,
    },
    {
      kind: "agent-message",
      id: "report",
      text: JSON.stringify({ revision, command: "bun test", exitCode, evidence: "case 12" }),
    },
  ],
})
export const review = (revision: string, approved: boolean) =>
  JSON.stringify({ revision, approved, evidence: "focus" })
