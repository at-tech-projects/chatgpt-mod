import { itemsFor, ticketLabel, type PanelProps } from "../views/model.ts"
import { questionsOf } from "../views/tracking/root-tickets.ts"
import { Refinement } from "./dialog.tsx"

export const ScopeChanges = ({ board, view }: PanelProps) =>
  itemsFor(view).flatMap((item) => {
    const { ticket, progress } = item
    if (!ticket.version || ticket.version !== progress.ticketVersion || ticket.state !== "open")
      return []
    return questionsOf(item)
      .filter((q) => q.scopeChange)
      .map((q) => (
        <Refinement
          key={JSON.stringify([ticket.id, q.jobId, q.attempt])}
          board={board}
          view={view}
          ticket={ticket}
          seed={[q.question, q.context].filter(Boolean).join("\n\n")}
          origin={
            "Changement de périmètre · " +
            ticketLabel(ticket) +
            " · " +
            q.taskId +
            " · Passage " +
            String(q.attempt)
          }
          label={"Revoir le périmètre · " + ticketLabel(ticket)}
        />
      ))
  })
