import {
  AgentSettings,
  Anchors,
  ConversationState,
  definePlugin,
  mount,
  Slots,
  useAgentSettings,
  useConversation,
} from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** Next effort of the model, in the order the model lists them. */
export const nextEffort = (efforts: ReadonlyArray<string>, current: string | null) =>
  efforts[(efforts.indexOf(current ?? "") + 1) % efforts.length] ?? null

/**
 * Title bar + agent settings + conversation state: "model · effort", a spinner while a turn runs;
 * clicking cycles the reasoning effort of the chat on screen.
 */
const AgentStatus = () => {
  const { settings, models, update } = useAgentSettings()
  const { running } = useConversation()
  if (settings === null) return null
  const efforts = models.find((model) => model.id === settings.model)?.efforts ?? []
  const effort = nextEffort(efforts, settings.effort)
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={running}
      title="Changer l’effort de raisonnement"
      onClick={() => {
        if (effort !== null) void update({ effort })
      }}
    >
      {[settings.model, settings.effort].filter((part) => part !== null).join(" · ")}
    </Button>
  )
}

export const plugin = definePlugin({
  id: "example-agent-status",
  name: "Example: agent status",
  inject: [Slots, AgentSettings, ConversationState],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Window.TitleBar, AgentStatus),
})
