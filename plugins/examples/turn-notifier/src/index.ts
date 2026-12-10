import { Conversation, definePlugin, Events, Notifications, notify, on } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

/** Notifications: a toast when a turn fails or is interrupted. */
export const plugin = definePlugin({
  id: "example-turn-notifier",
  name: "Example: turn notifier",
  inject: [Events, Notifications],
  config: Schema.Struct({}),
  setup: () =>
    on(Conversation.TurnCompleted, (turn) =>
      notify({
        title: turn.status === "completed" ? "Tour terminé" : "Tour interrompu",
        description: turn.error ?? `${Math.round((turn.durationMs ?? 0) / 1000)} s`,
        tone: turn.status === "completed" ? "success" : "warning",
      }),
    ),
})
