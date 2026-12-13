import { useActiveChat, useReadable } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"

import { canDelegate, type Board, type TicketProgress } from "./board.ts"
import type { Hub } from "./hub.ts"
import { agentName, itemsFor, preview, readable, stateLabel, ticketLabel } from "./views/model.ts"
import {
  between,
  heading,
  line,
  secondary,
  stack,
  StepIcon,
  surface,
} from "./views/presentation.tsx"

const recap = (item: TicketProgress) => {
  if (item.state === "done") {
    const review = item.steps.findLast((s) => s.state === "done")
    return readable(review?.evidence ?? "") || "Toutes les étapes sont validées."
  }
  if (item.stopping === true) return "Arrêt demandé, confirmation en attente."
  if (item.state === "active") {
    if (item.missions !== undefined && item.agentId === undefined) return item.detail
    const done = item.steps.filter((s) => s.state === "done").map((s) => s.label)
    return done.length > 0
      ? "Étapes terminées · " + done.join(", ")
      : "L’agent prépare sa proposition."
  }
  return readable(item.detail)
}

const style = {
  ...stack,
  ...surface,
  gap: 6,
  marginInline: "auto",
  width: "100%",
  maxWidth: 760,
  padding: "10px 12px 14px",
  maxHeight: "30vh",
  overflowY: "auto" as const,
}

type Props = { chatId: string; board: Board; open: (full: boolean) => void }
const canOpen = (progress: TicketProgress) =>
  progress.state === "active" && progress.stopping !== true && progress.agentId !== undefined

export const Digest = ({ board, chatId, open }: Props) => {
  const view = useReadable(board.view)
  if (view.protectedSession?.chatId !== chatId || !canDelegate(view.protectedSession)) return null
  const tracked = itemsFor(view).filter((item) => item.progress.steps.length > 0)
  const primary =
    tracked.find((i) => i.ticket.id === view.selected) ??
    tracked.find((i) => i.progress.state === "waiting" || i.progress.state === "blocked") ??
    tracked.find((i) => i.progress.state === "active") ??
    tracked.at(-1)
  if (!primary) return null
  const { ticket, progress } = primary
  const text = preview(recap(progress))
  const show = () => {
    board.select(ticket.id)
    open(tracked.length > 1)
  }
  return (
    <section aria-label="Résumé de l’orchestration" style={style}>
      <div style={{ ...between, gap: 4 }}>
        <div style={{ ...line, ...secondary }}>
          <StepIcon state={progress.state} />
          <span>
            {[progress.phase, stateLabel[progress.state], agentName(progress)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <div style={{ ...line, gap: 4 }}>
          {canOpen(progress) && board.openAgent && (
            <Button
              size="xs"
              variant="ghost"
              icon="user"
              onClick={() => board.openAgent?.(ticket.id)}
            >
              Voir l’agent
            </Button>
          )}
          <Button size="xs" variant="ghost" icon="sidebar" onClick={show}>
            {tracked.length > 1 ? String(tracked.length) + " tickets" : "Ouvrir le suivi"}
          </Button>
        </div>
      </div>
      <h3 style={heading}>{ticketLabel(ticket)}</h3>
      {text && <div style={{ userSelect: "text" }}>{text}</div>}
    </section>
  )
}

export const RootSummary = ({ hub, open }: { hub: Hub; open: (full: boolean) => void }) => {
  const id = useActiveChat()
  const record = useReadable(hub.boards).get(id ?? "")
  return id !== null && record ? (
    <Digest key={id} board={record.board} chatId={id} open={open} />
  ) : null
}
