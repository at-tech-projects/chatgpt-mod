import { useEffect, useRef } from "react"

import { useService } from "../react/react-services.tsx"
import { useScoped } from "../react/scoped.ts"
import { SessionWorkflow, type WorkflowChange } from "./session-workflow.ts"
import { type SessionEvent, Sessions } from "./sessions.ts"

/** One explicit session. Pass useActiveChat() to follow the screen, null to detach. */
export const useSessionEvent = (chatId: string | null, handler: (event: SessionEvent) => void) => {
  const sessions = useService(Sessions)
  const current = useRef(handler)
  useEffect(() => {
    current.current = handler
  })
  useScoped(
    () =>
      chatId === null
        ? null
        : sessions.onEvent((event) => {
            if (event.threadId === chatId) current.current(event)
          }),
    [sessions, chatId],
  )
}

/** Goal and queue signals are scoped independently from thread and turn notifications. */
export const useWorkflowChange = (
  chatId: string | null,
  handler: (change: WorkflowChange) => void,
) => {
  const workflow = useService(SessionWorkflow)
  const current = useRef(handler)
  useEffect(() => {
    current.current = handler
  })
  useScoped(
    () =>
      chatId === null
        ? null
        : workflow.forChat(chatId).watch((change) => {
            current.current(change)
          }),
    [workflow, chatId],
  )
}
