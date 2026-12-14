import { Effect } from "effect"

import { sessionAtRest } from "../../sessions/active-turn.ts"
import {
  SessionError,
  type Sessions,
  type SessionThread,
  type SessionTurn,
} from "../../sessions/sessions.ts"
import type { Worktrees } from "../../worktrees/worktrees.ts"
import { worktreeOperations } from "./simulated-guard.ts"
import { type Call, type Result, type State, stateFor } from "./simulated-state.ts"

const unavailable = (message: string) =>
  Effect.fail(new SessionError({ reason: "unavailable", message }))
const page = <A>(data: readonly A[]) => ({ data, nextCursor: null, backwardsCursor: null })

const running = (item: SessionThread | undefined, turnId: string) => {
  const last = item?.turns.at(-1)
  return last?.id === turnId && last.status === "inProgress"
}

const startTurn =
  (state: State, readOnly = false, strict = true): Sessions["Service"]["startTurn"] =>
  (id, text) =>
    Effect.suspend(() => {
      const item = state.threads.get(id)
      if (!item || !sessionAtRest(item.status) || (strict && state.protectedIds.has(id)))
        return unavailable("Turn refused")
      const turn = state.begin("turn-" + String(state.calls.length + 1), text)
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

const turnHandlers = (state: State, strict: boolean): Partial<Sessions["Service"]> => ({
  startTurn: startTurn(state, false, strict),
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

const resumeChild =
  (state: State): Sessions["Service"]["resume"] =>
  (id, options) =>
    Effect.suspend(() => {
      const child = state.threads.get(id)
      if (
        !child ||
        child.parentThreadId === null ||
        child.status.type !== "notLoaded" ||
        child.ephemeral
      )
        return unavailable("Expected an unloaded persistent child")
      const thread: SessionThread = { ...child, status: { type: "idle" } }
      state.threads.set(id, thread)
      return Effect.succeed({
        thread: options?.excludeTurns === true ? { ...thread, turns: [] } : thread,
        collaborationMode: null,
        turnsBackwardsCursor: null,
        itemsBackwardsCursor: null,
      })
    })
const simulate = (state: State, canProtect: boolean): Partial<Sessions["Service"]> => ({
  ...turnHandlers(state, canProtect),
  resume: resumeChild(state),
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
    // Like Codex: a turn that failed at the provider leaves the thread in systemError.
    status: { type: turn.status === "failed" ? "systemError" : "idle" },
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
    /** Places taken since creation or the last reload, undefined without a limit. */
    usedPlaces: (id: string) => state.capacities.get(id)?.used,
    /** Roots reloaded by recycleGuarded, in order. */
    recycled: state.recycled as readonly string[],
    /** Coordination catalog and providers. Edit models and failing before the first request. */
    coordination: state.coordination,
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
