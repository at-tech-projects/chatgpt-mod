import {
  Anchors,
  Composer,
  definePlugin,
  type MessageActionProps,
  mount,
  Slots,
  useComposer,
} from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** Message actions: a "Follow up" button under each answer that prepares a follow-up prompt. */
const FollowUp = ({ role }: MessageActionProps) => {
  const { insert } = useComposer()
  if (role !== "assistant") return null
  return (
    <Button
      tone="ghost"
      size="small"
      onClick={() => {
        void insert("Peux-tu détailler ta dernière réponse ? ")
      }}
    >
      Approfondir
    </Button>
  )
}

export const plugin = definePlugin({
  id: "example-message-follow-up",
  name: "Example: message follow-up",
  inject: [Slots, Composer],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Message.Actions, FollowUp),
})
