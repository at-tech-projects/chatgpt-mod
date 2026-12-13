import { Effect } from "effect"

import {
  type ChatWorkflow,
  type SessionWorkflow,
  SessionWorkflowError,
  type WorkflowChange,
} from "../../sessions/session-workflow.ts"

type Overrides = Partial<Pick<ChatWorkflow, "review" | "preparePlan">> & {
  readonly goal?: Partial<ChatWorkflow["goal"]>
  readonly queue?: Partial<ChatWorkflow["queue"]>
}

const missing = () =>
  Effect.fail(
    new SessionWorkflowError({
      reason: "unavailable",
      message: "No workflow handler configured for this chat",
    }),
  )

export const makeTestSessionWorkflow = (handlers?: (chatId: string) => Overrides) => {
  const listeners = new Set<(id: string, event: WorkflowChange) => void>()
  const service: SessionWorkflow["Service"] = {
    forChat: (chatId) => {
      const overrides = handlers?.(chatId)
      return {
        goal: { read: missing, change: missing, clear: missing, ...overrides?.goal },
        queue: {
          list: missing,
          add: missing,
          edit: missing,
          remove: missing,
          reorder: missing,
          start: missing,
          ...overrides?.queue,
        },
        preparePlan: overrides?.preparePlan ?? missing,
        review: overrides?.review ?? missing,
        watch: (notify) => {
          const listener = (id: string, event: WorkflowChange) => {
            if (id === chatId) notify(event)
          }
          return Effect.acquireRelease(
            Effect.sync(() => listeners.add(listener)),
            () => Effect.sync(() => listeners.delete(listener)),
          ).pipe(Effect.asVoid)
        },
      }
    },
  }
  return {
    service,
    emit: (id: string, change: WorkflowChange) => {
      for (const listener of listeners) listener(id, change)
    },
  }
}
