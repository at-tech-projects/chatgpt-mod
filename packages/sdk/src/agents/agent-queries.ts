import { Effect } from "effect"

import { findSessionTurn, sessionAtRest } from "../sessions/active-turn.ts"
import type { SessionPage, Sessions, SessionThread, SessionTurn } from "../sessions/sessions.ts"
import type { AgentJob } from "./agent-jobs.ts"
import { AgentJobError, type AgentScope, matchesAgent } from "./agent-scope.ts"

const project = (thread: SessionThread) => thread.projectId ?? thread.cwd

/** Use this for a coordinator that requires a top-level chat at rest (idle or systemError). */
export const rootAgentScope = (sessions: Sessions["Service"], chatId: string) =>
  Effect.gen(function* () {
    const thread = yield* sessions.read(chatId)
    if (thread.id !== chatId || thread.parentThreadId !== null || !project(thread).trim()) {
      return yield* new AgentJobError({ reason: "WrongScope" })
    }
    if (!sessionAtRest(thread.status)) return yield* new AgentJobError({ reason: "Unavailable" })
    return { chatId, projectId: project(thread) }
  })

const available = (child: SessionThread, scope: AgentScope, includeUnloaded: boolean) =>
  child.id !== scope.chatId &&
  matchesAgent(scope, child.id, child) &&
  ((child.status.type === "idle" && child.canAcceptDirectInput === true) ||
    (includeUnloaded &&
      child.status.type === "notLoaded" &&
      !child.ephemeral &&
      child.canAcceptDirectInput !== false))

/** Unloaded children require an explicit resumeAgent before they can receive a task. */
export const availableAgents = (
  sessions: Sessions["Service"],
  scope: AgentScope,
  { includeUnloaded = false }: { readonly includeUnloaded?: boolean } = {},
) =>
  Effect.gen(function* () {
    const current = yield* rootAgentScope(sessions, scope.chatId)
    if (current.projectId !== scope.projectId)
      return yield* new AgentJobError({ reason: "WrongScope" })
    const found = new Map<string, SessionThread>()
    const cursors = new Set<string>()
    let cursor: string | null = null
    do {
      const page: SessionPage<SessionThread> = yield* sessions.children(scope.chatId, {
        cursor,
        limit: 100,
      })
      for (const child of page.data) {
        if (available(child, scope, includeUnloaded)) found.set(child.id, child)
        else found.delete(child.id)
      }
      cursor = page.nextCursor
      if (cursor !== null) {
        if (cursors.has(cursor)) return yield* new AgentJobError({ reason: "Unconfirmed" })
        cursors.add(cursor)
      }
    } while (cursor !== null)
    return [...found.values()]
  })

/** A turn-completed notification may contain only a summary. Read the matching full output. */
export const agentResult = (sessions: Sessions["Service"], job: AgentJob, observed?: SessionTurn) =>
  Effect.gen(function* () {
    if (job.status !== "completed" || job.turnId === null)
      return yield* new AgentJobError({ reason: "Unconfirmed" })
    if (
      observed?.id === job.turnId &&
      observed.itemsView === "full" &&
      observed.status === "completed"
    ) {
      return observed
    }
    const turn = yield* findSessionTurn(sessions, job.agentId, job.turnId)
    if (turn?.status !== "completed" || turn.itemsView !== "full")
      return yield* new AgentJobError({ reason: "Unconfirmed" })
    return turn
  })
