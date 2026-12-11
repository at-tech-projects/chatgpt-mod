import {
  Anchors,
  Conversation,
  definePanel,
  definePlugin,
  Events,
  mount,
  on,
  Panels,
  registerPanel,
  Slots,
  usePanel,
  useReadable,
  writable,
} from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"

/**
 * Events: the chat on screen, then prompts sent and turns started/completed in it (user turns
 * only, the default), listed in a side panel.
 */
const log = writable<ReadonlyArray<string>>([])
/** Only the chat shown in this window. */
const ACTIVE = { scope: "active" } as const
const record = (line: string) =>
  Effect.sync(() => {
    log.set([line, ...log.get()].slice(0, 30))
  })

const TurnLog = () => {
  const lines = useReadable(log)
  if (lines.length === 0) return <p style={{ padding: 16 }}>Aucun événement pour l’instant.</p>
  return (
    <ol style={{ padding: "8px 16px 16px 32px", margin: 0, display: "grid", gap: 6 }}>
      {lines.map((line, index) => (
        <li key={`${lines.length - index}`}>{line}</li>
      ))}
    </ol>
  )
}

const TurnLogPanel = definePanel({
  id: "turn-log",
  title: "Journal des tours",
  component: TurnLog,
})

const Toggle = () => {
  const panel = usePanel(TurnLogPanel)
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void (panel.isOpen ? panel.close() : panel.open())}
    >
      Tours
    </Button>
  )
}

export const plugin = definePlugin({
  id: "example-turn-log",
  name: "Example: turn log",
  inject: [Events, Panels, Slots],
  config: Schema.Struct({}),
  setup: () =>
    Effect.all([
      Effect.sync(() => {
        log.set([])
      }),
      on(Conversation.ActiveChanged, ({ chatId }) =>
        record(chatId === null ? "chat affiché : aucun" : `chat affiché : ${chatId.slice(-6)}`),
      ),
      on(
        Conversation.PromptSubmitted,
        (prompt) => record(`prompt envoyé : « ${prompt.text} »`),
        ACTIVE,
      ),
      on(
        Conversation.TurnStarted,
        (turn) => record(`tour démarré (${turn.turnId.slice(-6)})`),
        ACTIVE,
      ),
      on(
        Conversation.TurnCompleted,
        (turn) => record(`tour ${turn.status} en ${turn.durationMs ?? "?"} ms`),
        ACTIVE,
      ),
      on(
        Conversation.ItemCompleted,
        ({ item }) =>
          item.kind === "agent-message" || item.kind === "user-message"
            ? record(`${item.kind} : « ${item.text} »`)
            : Effect.void,
        ACTIVE,
      ),
      registerPanel(TurnLogPanel),
      mount(Anchors.Window.TitleBar, Toggle),
    ]),
})
