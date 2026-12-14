import { lastPublicTurnMessage, Sessions, useService, useSessionEvent } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import { useEffect, useState } from "react"

import { proposedNeed } from "./guidance.ts"

// Re-read the latest full turn on entry and completion. Notifications can omit the items.
export const useReply = (chatId: string) => {
  const sessions = useService(Sessions)
  const [revision, refresh] = useState(0)
  const [reply, setReply] = useState("")
  useSessionEvent(chatId, (event) => {
    if (event.kind === "turn-started" || event.kind === "turn-completed") {
      setReply("")
      refresh((n) => n + 1)
    }
  })
  useEffect(() => {
    const controller = new AbortController()
    const load = sessions
      .listTurns(chatId, { limit: 1, itemsView: "full", sortDirection: "desc" })
      .pipe(
        Effect.map(({ data: [turn] }) => {
          if (
            turn?.status !== "completed" ||
            turn.error !== null ||
            !turn.items.some((item) => item.kind === "user-message") ||
            turn.items.some((item) => item.kind === "agent-dispatch")
          )
            return ""
          const text = lastPublicTurnMessage(turn)?.text.trim() ?? ""
          return proposedNeed(text) ? text : ""
        }),
        Effect.orElseSucceed(() => ""),
        Effect.map(setReply),
      )
    Effect.runFork(load, { signal: controller.signal })
    return () => {
      controller.abort()
    }
  }, [sessions, chatId, revision])
  return reply
}
