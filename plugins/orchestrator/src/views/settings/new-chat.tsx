import {
  ChatNavigation,
  type NewChatSetupProps,
  Notifications,
  Panels,
  PluginContext,
  Sessions,
  Tabs,
  useNewChatClaim,
  useNotify,
  useService,
} from "@chatgpt-mod/sdk"
import { Switch } from "@chatgpt-mod/ui"
import { useEffect, useMemo, useState } from "react"

import type { Hub } from "../../tracking/hub.ts"
import { newChatStart } from "../../tracking/new-chat-start.ts"

type Props = NewChatSetupProps & { readonly hub: Hub; readonly inspector: string }

const useStart = ({ hub, inspector }: Omit<Props, "cwd">) => {
  const sessions = useService(Sessions)
  const navigation = useService(ChatNavigation)
  const notices = useService(Notifications)
  const tabs = useService(Tabs)
  const panels = useService(Panels)
  const { id: owner } = useService(PluginContext)
  return useMemo(
    () => newChatStart({ sessions, navigation, notices, tabs, panels, owner }, hub, inspector),
    [sessions, navigation, notices, tabs, panels, owner, hub, inspector],
  )
}

/**
 * Switch of the new-chat settings row. On, the first message starts a dedicated session with
 * local control instead of a Codex chat. It leaves with the new-chat screen.
 */
export const NewChatSwitch = ({ cwd, ...props }: Props) => {
  const sessions = useService(Sessions)
  const notify = useNotify()
  const [on, setOn] = useState(false)
  const available = cwd !== null && sessions.createGuardedAt !== undefined
  const start = useStart(props)
  const support = useNewChatClaim(on && available ? start : null)
  const refused = support?._tag === "Unsupported"
  useEffect(() => {
    if (!refused) return
    setOn(false)
    notify({ tone: "warning", title: "Mode Orchestrator indisponible sur cet écran." })
  }, [refused, notify])
  return (
    <Switch size="sm" checked={on && available} disabled={!available} onCheckedChange={setOn}>
      Orchestrator
    </Switch>
  )
}
