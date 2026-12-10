import { Anchors, definePlugin, mount, Slots, useChats, Workspace } from "@chatgpt-mod/sdk"
import { colorTokens, cssVar } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** Workspace data + project rows: the number of recent chats next to each project. */
const ChatCount = ({ projectId }: { readonly projectId: string }) => {
  const chats = useChats({ projectId })
  if (chats.status !== "ready" || chats.value.length === 0) return null
  return (
    <span style={{ fontSize: 11, color: cssVar(colorTokens.textTertiary) }}>
      {chats.value.length}
    </span>
  )
}

export const plugin = definePlugin({
  id: "example-project-badges",
  name: "Example: project badges",
  inject: [Slots, Workspace],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Sidebar.ProjectRow, ChatCount),
})
