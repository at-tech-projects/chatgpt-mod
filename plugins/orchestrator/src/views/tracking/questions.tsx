import { cssVar } from "@chatgpt-mod/ui"

import { targetOf } from "../../agent/target.ts"
import { labels } from "../../batch/workflow.ts"
import { itemsFor, type PanelProps, ticketLabel } from "../model.ts"
import { secondary, stack } from "../presentation.tsx"
import { QuestionPanel } from "./question-panel.tsx"
import { questionsOf } from "./root-tickets.ts"

export const Questions = ({ board, view }: PanelProps) => {
  const parent = view.protectedSession?.chatId
  const entries = itemsFor(view).flatMap((item) =>
    questionsOf(item).map((question) => ({
      ticket: item.ticket,
      progress: item.progress,
      question,
    })),
  )
  if (entries.length === 0) return null
  return (
    <section aria-label="Questions des agents" style={{ ...stack, gap: 0 }}>
      {entries.map(({ ticket, progress, question }) => {
        const { taskId, attempt } = question
        const phase = labels[taskId] ?? taskId
        const title = ticketLabel(ticket) + " · " + phase + " · Passage " + String(attempt)
        const target = parent === undefined ? undefined : targetOf(view, parent, ticket.id, taskId)
        return (
          <article
            key={JSON.stringify([ticket.id, taskId])}
            aria-label={title}
            style={{ ...stack, gap: 6, padding: 12, borderTop: "1px solid " + cssVar("border") }}
          >
            <div style={secondary}>{title}</div>
            <QuestionPanel
              inAgent={false}
              board={board}
              view={view}
              ticket={ticket}
              progress={progress}
              question={question}
              target={target}
            />
          </article>
        )
      })}
    </section>
  )
}
