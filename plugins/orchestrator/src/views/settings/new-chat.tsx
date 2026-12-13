import {
  type NewChatSetupProps,
  type NewChatHandler,
  Sessions,
  useNewChatClaim,
  useNotify,
  useService,
} from "@chatgpt-mod/sdk"
import { Switch } from "@chatgpt-mod/ui"
import { useEffect, useState } from "react"

type Props = NewChatSetupProps & { readonly start: NewChatHandler }

/**
 * Switch of the new-chat settings row. On, the first message starts a dedicated session with
 * local control instead of a Codex chat. It leaves with the new-chat screen.
 */
export const NewChatSwitch = ({ cwd, start }: Props) => {
  const sessions = useService(Sessions)
  const notify = useNotify()
  const [on, setOn] = useState(false)
  const available =
    cwd !== null &&
    sessions.createGuardedAt !== undefined &&
    sessions.startGuardedDiscussion !== undefined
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
