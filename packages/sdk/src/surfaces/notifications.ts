import { Context, Effect } from "effect"
import { useCallback } from "react"

import { useService } from "../react/react-services.tsx"

/** A transient notification shown by the core (one toaster per window, bottom right). */
export interface Notice {
  readonly title: string
  readonly description?: string
  readonly tone?: "neutral" | "success" | "danger" | "warning" | "info"
  /** Milliseconds before it disappears; 0 keeps it until dismissed (default 5000). */
  readonly duration?: number
}

export class Notifications extends Context.Service<
  Notifications,
  { readonly show: (notice: Notice) => Effect.Effect<void> }
>()("@chatgpt-mod/sdk/Notifications") {}

/** Shows a notification (inject `Notifications`). */
export const notify = (notice: Notice) =>
  Effect.gen(function* () {
    const notifications = yield* Notifications
    yield* notifications.show(notice)
  })

/** A function showing notifications, for components (inject `Notifications`). */
export const useNotify = () => {
  const notifications = useService(Notifications)
  return useCallback(
    (notice: Notice) => {
      Effect.runFork(notifications.show(notice))
    },
    [notifications],
  )
}
