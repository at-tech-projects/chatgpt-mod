import { type Tab, useActiveChat, useReadable, useTab } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"

import type { Board } from "../tracking/board.ts"
import type { Hub } from "../tracking/hub.ts"
import { AgentView } from "../views/tracking/agent.tsx"
import { useAgentFeed } from "./focus.ts"
import { type Target, targetOf, sameAttempt } from "./target.ts"

const Live = ({
  board,
  focus,
  visible,
  back,
}: {
  board: Board
  focus: Target
  visible: boolean
  back: () => void
}) => {
  const view = useReadable(board.view)
  const target = targetOf(view, focus.chatId, focus.ticketId, focus.missionId)
  const active = visible && sameAttempt(target, focus)
  const live = useAgentFeed(focus, active)
  return <AgentView board={board} focus={focus} live={live} onReturn={back} />
}

export function AgentScreen({
  hub,
  agent,
  inspect,
  overview,
}: {
  hub: Hub
  agent: Tab
  inspect: Tab
  overview: Tab
}) {
  const chat = useActiveChat()
  const focus = useReadable(hub.focus)
  const current = useTab(agent)
  const origin = useReadable(hub.fromBoard)
  const panel = useTab(origin === null ? inspect : overview)
  const entry = useReadable(hub.boards).get(chat ?? "")
  const back = () => {
    void panel.open({ fullView: origin === "full" })
  }
  if (!focus || focus.chatId !== chat || entry?.location.projectId !== focus.projectId)
    return <Button onClick={back}>Retour à l’orchestration</Button>
  return (
    <Live
      key={JSON.stringify([
        focus.projectId,
        focus.source,
        focus.ticketVersion,
        focus.chatId,
        focus.jobId,
        focus.agentId,
        focus.attempt,
      ])}
      board={entry.board}
      focus={focus}
      visible={current.isActive}
      back={back}
    />
  )
}
