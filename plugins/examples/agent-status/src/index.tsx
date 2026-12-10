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
import { colorTokens, cssVar } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** Next effort of the model, in the order the model lists them. */
export const nextEffort = (efforts: ReadonlyArray<string>, current: string | null) =>
  efforts[(efforts.indexOf(current ?? "") + 1) % efforts.length] ?? null

/**
 * Title bar + agent settings + conversation state: "model · effort", a dot while a turn runs;
 * clicking cycles the reasoning effort of the chat on screen.
 */
const AgentStatus = () => {
  const { settings, models, update } = useAgentSettings()
  const { running } = useConversation()
  if (settings === null) return null
  const efforts = models.find((model) => model.id === settings.model)?.efforts ?? []
  const effort = nextEffort(efforts, settings.effort)
  return (
    <button
      type="button"
      title="Changer l’effort de raisonnement"
      style={{
        font: "inherit",
        fontSize: 12,
        background: "none",
        border: 0,
        cursor: "pointer",
        color: cssVar(colorTokens.textSecondary),
      }}
      onClick={() => {
        if (effort !== null) void update({ effort })
      }}
    >
      {running ? "● " : ""}
      {[settings.model, settings.effort].filter((part) => part !== null).join(" · ")}
    </button>
  )
}

export const plugin = definePlugin({
  id: "example-agent-status",
  name: "Example: agent status",
  inject: [Slots, AgentSettings, ConversationState],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Window.TitleBar, AgentStatus),
})
