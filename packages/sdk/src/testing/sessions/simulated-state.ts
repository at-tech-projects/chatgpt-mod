import type { SessionThread, SessionTurn } from "../../sessions/sessions.ts"
import { coordinationState } from "./simulated-coordination.ts"

const thread = (id: string, projectId: string, parentThreadId: string | null): SessionThread => ({
  id,
  projectId,
  parentThreadId,
  sessionId: "session-" + id,
  cwd: "/virtual/project",
  forkedFromId: null,
  name: null,
  updatedAt: 1,
  model: null,
  reasoningEffort: null,
  agentRole: null,
  agentNickname: null,
  canAcceptDirectInput: true,
  ephemeral: false,
  historyMode: "paginated",
  preview: "",
  status: { type: "idle" },
  turns: [],
})

const begin = (id: string, text: string): SessionTurn => ({
  id,
  rootTurnId: null,
  status: "inProgress",
  startedAt: 1,
  completedAt: null,
  durationMs: null,
  error: null,
  itemsView: "full",
  items: [{ kind: "user-message", id: id + "-input", text }],
})

export interface Call {
  readonly readOnly: boolean
  readonly threadId: string
  readonly turnId: string
  readonly text: string
  readonly cwd: string
}
export type Result =
  | string
  | (Pick<SessionTurn, "items"> & {
      readonly status?: Exclude<SessionTurn["status"], "inProgress">
      readonly error?: string
    })

export const stateFor = (projectId: string, chatId: string, readOnly: Set<string>) => {
  const threads = new Map<string, SessionThread>()
  const protectedIds = new Set<string>()
  const created: string[] = []
  const lostReplies = new Set<"startTurn" | "spawnChild" | "interruptTurn">()
  let sequence = 0
  const add = (parent: string | null, id: string) => {
    const value = thread(id, projectId, parent)
    threads.set(id, value)
    return value
  }
  add(null, chatId)
  const create = (parent: string | null) => {
    let id = ""
    do {
      id = "sim-" + String(++sequence)
    } while (threads.has(id))
    created.push(id)
    return add(parent, id)
  }
  const get = (id: string) => {
    const item = threads.get(id)
    if (!item) throw new Error("Missing simulated session " + id)
    return item
  }
  return {
    begin,
    readOnly,
    lostReplies,
    threads,
    protectedIds,
    capacities: new Map<string, { limit: number; used: number }>(),
    created,
    calls: [] as Call[],
    steers: [] as Call[],
    interrupts: [] as string[],
    compacted: [] as string[],
    recycled: [] as string[],
    coordination: coordinationState(),
    create,
    get,
  }
}

export type State = ReturnType<typeof stateFor>
