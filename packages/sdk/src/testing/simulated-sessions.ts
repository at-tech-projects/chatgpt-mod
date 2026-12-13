import { Effect } from "effect"

import { SessionError, type Sessions, type SessionThread, type SessionTurn } from "../sessions.ts"
import type { Worktrees } from "../worktrees.ts"
import { worktreeOperations } from "./simulated-guard.ts"

const unavailable = (message: string) =>
  Effect.fail(new SessionError({ reason: "unavailable", message }))
const page = <A>(data: readonly A[]) => ({ data, nextCursor: null, backwardsCursor: null })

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

interface Call {
  readonly readOnly: boolean
  readonly threadId: string
  readonly turnId: string
  readonly text: string
  readonly cwd: string
}
type Result =
  | string
  | (Pick<SessionTurn, "items"> & {
      readonly status?: Exclude<SessionTurn["status"], "inProgress">
      readonly error?: string
    })

const stateFor = (projectId: string, chatId: string, readOnly: Set<string>) => {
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
    create,
    get,
  }
}

export type State = ReturnType<typeof stateFor>
const running = (item: SessionThread | undefined, turnId: string) => {
  const last = item?.turns.at(-1)
  return last?.id === turnId && last.status === "inProgress"
}

const startTurn =
  (state: State, readOnly = false): Sessions["Service"]["startTurn"] =>
  (id, text) =>
    Effect.suspend(() => {
      const item = state.threads.get(id)
      if (!item || item.status.type !== "idle" || state.protectedIds.has(id))
        return unavailable("Turn refused")
      const turn = begin("turn-" + String(state.calls.length + 1), text)
      if (readOnly) state.readOnly.add(id)
      state.calls.push({ threadId: id, turnId: turn.id, text, cwd: item.cwd, readOnly })
      state.threads.set(id, {
        ...item,
        turns: [...item.turns, turn],
        status: { type: "active", activeFlags: [] },
      })
      if (state.lostReplies.delete("startTurn")) return unavailable("Lost turn reply")
      return Effect.succeed(turn)
    })

const turnHandlers = (state: State): Partial<Sessions["Service"]> => ({
  startTurn: startTurn(state),
  steerTurn: (id, turnId, text) =>
    Effect.suspend(() => {
      const target = state.threads.get(id)
      if (!target || !running(target, turnId)) return unavailable("Stale turn")
      const readOnly = state.readOnly.has(id)
      state.steers.push({ threadId: id, turnId, text, cwd: target.cwd, readOnly })
      return Effect.succeed(turnId)
    }),
  interruptTurn: (id, turnId) =>
    Effect.suspend(() => {
      if (!running(state.threads.get(id), turnId)) return unavailable("Stale turn")
      state.interrupts.push(turnId)
      return state.lostReplies.delete("interruptTurn")
        ? unavailable("Lost interrupt reply")
        : Effect.void
    }),
  listTurns: (id, options) =>
    Effect.suspend(() => {
      const item = state.threads.get(id)
      if (!item) return unavailable("Unknown session")
      return Effect.succeed(
        page(options?.sortDirection === "asc" ? item.turns : item.turns.toReversed()),
      )
    }),
  compact: (id) =>
    Effect.sync(() => {
      state.compacted.push(id)
    }),
})

const simulate = (state: State, canProtect: boolean): Partial<Sessions["Service"]> => ({
  ...turnHandlers(state),
  read: (id) =>
    Effect.suspend(() => {
      const item = state.threads.get(id)
      return item ? Effect.succeed(item) : unavailable("Unknown session")
    }),
  children: (parent) =>
    Effect.sync(() => page([...state.threads.values()].filter((t) => t.parentThreadId === parent))),
  protection: (id) =>
    Effect.sync(() => ({
      chatId: id,
      status: state.protectedIds.has(id) ? ("protected" as const) : ("blocked" as const),
      reason: "Simulator",
    })),
  createProtected: (id) =>
    Effect.sync(() => {
      if (!canProtect || !state.threads.has(id))
        return { chatId: id, status: "blocked" as const, reason: "Protection unavailable" }
      const root = state.create(null)
      state.protectedIds.add(root.id)
      return { chatId: root.id, status: "protected" as const, reason: "Simulator" }
    }),
  ...(canProtect
    ? {
        spawnChild: (parent: string) =>
          Effect.suspend(() => {
            if (!state.protectedIds.has(parent)) return unavailable("Parent unprotected")
            const child = state.create(parent)
            return state.lostReplies.delete("spawnChild")
              ? unavailable("Lost child reply")
              : Effect.succeed(child.id)
          }),
      }
    : {}),
})

const finish = (state: State, id: string, result: Result) => {
  const current = state.get(id)
  const last = current.turns.at(-1)
  if (!last || last.status !== "inProgress") throw new Error("No running turn for " + id)
  state.readOnly.delete(id)
  const response =
    typeof result === "string"
      ? { items: [{ kind: "agent-message" as const, id: last.id + "-reply", text: result }] }
      : result
  const turn: SessionTurn = {
    ...last,
    status: response.status ?? "completed",
    completedAt: 2,
    error: response.error ?? null,
    items: [...last.items, ...response.items],
  }
  state.threads.set(id, {
    ...current,
    status: { type: "idle" },
    turns: current.turns.with(current.turns.length - 1, turn),
  })
  return { kind: "turn-completed" as const, threadId: id, turn }
}

export const simulatedSessions = (
  project: string,
  chat: string,
  canProtect: boolean,
  readOnly: Set<string>,
  guardHost?: Worktrees["Service"],
) => {
  const state = stateFor(project, chat, readOnly)
  return {
    service: {
      ...simulate(state, canProtect),
      ...worktreeOperations(state, guardHost, canProtect, startTurn),
    },
    thread: state.get,
    threadCapacity: (id: string) => state.capacities.get(id)?.limit,
    created: state.created as readonly string[],
    turns: state.calls as readonly Call[],
    steering: state.steers as readonly Call[],
    interrupts: state.interrupts as readonly string[],
    compactions: state.compacted as readonly string[],
    loseNextReply: (operation: "startTurn" | "spawnChild" | "interruptTurn") => {
      state.lostReplies.add(operation)
    },
    unload: (id: string) => {
      const item = state.get(id)
      if (item.status.type !== "idle") throw new Error("Expected an idle session")
      state.protectedIds.delete(id)
      state.threads.set(id, { ...item, status: { type: "notLoaded" } })
    },
    revoke: (id: string) => {
      state.protectedIds.delete(id)
    },
    finish: (id: string, result: Result) => finish(state, id, result),
    destroy: (id: string) => {
      const item = state.get(id)
      if (item.parentThreadId === null || item.status.type !== "idle")
        throw new Error("Expected an idle child")
      state.threads.delete(id)
      return { kind: "deleted" as const, threadId: id }
    },
  }
}
