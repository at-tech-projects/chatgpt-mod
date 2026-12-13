import type { SessionThread } from "@chatgpt-mod/sdk"

export const thread: SessionThread = {
  id: "A",
  sessionId: "session-A",
  parentThreadId: null,
  forkedFromId: null,
  agentRole: null,
  agentNickname: null,
  ephemeral: false,
  historyMode: "paginated",
  name: null,
  preview: "Example",
  cwd: "C:/sample",
  updatedAt: 1,
  model: "model",
  reasoningEffort: "high",
  status: { type: "idle" },
  turns: [],
}
export const child: SessionThread = {
  ...thread,
  id: "B",
  sessionId: "session-B",
  parentThreadId: "A",
  agentRole: "reviewer",
  agentNickname: "Orion",
  canAcceptDirectInput: false,
  status: { type: "active", activeFlags: ["waitingOnApproval"] },
}
