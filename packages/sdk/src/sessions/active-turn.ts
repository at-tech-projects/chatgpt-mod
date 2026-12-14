import { Effect } from "effect"

import {
  SessionError,
  type SessionPage,
  Sessions,
  type SessionStatus,
  type SessionTurn,
} from "./sessions.ts"

export interface TurnRoot {
  readonly chatId: string
  readonly rootTurnId: string
}

/** No turn runs. A root whose last turn failed reports systemError and still accepts work. */
export const sessionAtRest = (status: SessionStatus) =>
  status.type === "idle" || status.type === "systemError"

// The persisted history can lag a newly accepted turn, even with itemsView=full.
export const provisional = (turn: SessionTurn, active: boolean) =>
  turn.status === "interrupted" && turn.completedAt === null && (turn.startedAt !== null || active)

/** Recover a precise turn even if the session moved on while a plugin was offline. */
export const findSessionTurn = (
  sessions: Sessions["Service"],
  chatId: string,
  turnId: string,
  itemsView: SessionTurn["itemsView"] = "full",
) =>
  Effect.gen(function* () {
    let cursor: string | null = null
    const seen = new Set<string>()
    for (;;) {
      const page: SessionPage<SessionTurn> = yield* sessions.listTurns(chatId, {
        cursor,
        sortDirection: "desc",
        limit: 100,
        itemsView,
      })
      const turn = page.data.find((item) => item.id === turnId)
      if (turn !== undefined) return turn
      cursor = page.nextCursor
      if (cursor === null) return null
      if (seen.has(cursor)) {
        return yield* new SessionError({
          reason: "incompatible",
          message: "Repeated cursor in session history",
        })
      }
      seen.add(cursor)
    }
  })

/** A root may own several turns. Review on Codex 0.175 returns a root before starting its worker. */
export const resolveActiveTurn = (sessions: Sessions["Service"], root: TurnRoot) =>
  Effect.gen(function* () {
    const page = yield* sessions.listTurns(root.chatId, { sortDirection: "desc", limit: 100 })
    const matching = page.data.filter((turn) => belongsTo(turn, root.rootTurnId))
    if (matching.length > 1) {
      return yield* new SessionError({
        reason: "incompatible",
        message: "Ambiguous active turn for this root",
      })
    }
    return matching[0] ?? null
  })

const belongsTo = (turn: SessionTurn, id: string) =>
  turn.status === "inProgress" && (turn.rootTurnId ?? turn.id) === id

/** No fallback to the last turn on screen. Codex rechecks the exact id at execution time. */
export const interruptActiveTurn = (root: TurnRoot) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const turn = yield* resolveActiveTurn(sessions, root)
    if (turn === null) return false
    yield* sessions.interruptTurn(root.chatId, turn.id)
    return true
  })
