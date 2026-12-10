import { Anchors, definePlugin, mount, Slots, useChats, Workspace } from "@chatgpt-mod/sdk"
import { Badge } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** Workspace data + project rows: the number of recent chats next to each project. */
const ChatCount = ({ projectId }: { readonly projectId: string }) => {
  const chats = useChats({ projectId })
  if (chats.status !== "ready" || chats.value.length === 0) return null
  return (
    <Badge size="sm" pill>
      {chats.value.length}
    </Badge>
  )
}

export const plugin = definePlugin({
  id: "example-project-badges",
  name: "Example: project badges",
  inject: [Slots, Workspace],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Sidebar.ProjectRow, ChatCount),
})
