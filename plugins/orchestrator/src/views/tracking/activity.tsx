import { Button } from "@chatgpt-mod/ui"
import { useState } from "react"

import { Markdown } from "../markdown.tsx"
import { itemsFor, ticketLabel, type PanelProps } from "../model.ts"
import { secondary, heading, stack, line, muted } from "../presentation.tsx"
import { wrapButton } from "./actions.tsx"
const History = (view: PanelProps["view"]) => {
  const { progress, tickets } = view
  const tracked = new Set(itemsFor(view).map((item) => item.ticket.id))
  const entries = progress.filter((entry) => entry.history.length > 0 && tracked.has(entry.id))
  if (entries.length === 0) return <div style={secondary}>Aucune activité pour le moment.</div>
  const labels = new Map(tickets.map((ticket) => [ticket.id, ticketLabel(ticket)]))
  return entries.map(({ id, history, visibleHistory }) => (
    <div key={id} style={{ ...stack, gap: 6 }}>
      <h3 style={heading}>{labels.get(id) ?? "Ticket hors liste"}</h3>
      <ol style={{ ...stack, gap: 6, margin: 0, paddingInlineStart: 20, color: muted }}>
        {(visibleHistory ?? history).toReversed().map((event, index) => (
          <li key={index}>
            {event.length > 160 || event.includes("\n") ? (
              <details>
                <summary style={{ cursor: "pointer" }}>
                  {event.split("\n")[0]?.slice(0, 100)}
                </summary>
                <Markdown text={event} />
              </details>
            ) : (
              <Markdown text={event} />
            )}
          </li>
        ))}
      </ol>
    </div>
  ))
}

export const Activity = ({ board: { insertSummary: insert }, view }: PanelProps) => {
  const { busy, summary } = view
  const [preview, show] = useState(false)
  return (
    <section style={{ ...stack, padding: "0 6px" }}>
      {summary !== "" && (
        <>
          <div style={line}>
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={preview}
              onClick={() => {
                show(!preview)
              }}
              trailingIcon={preview ? "chevron-up" : "chevron-down"}
            >
              Aperçu du brouillon
            </Button>
            <Button icon="compose" size="sm" style={wrapButton} onClick={insert} disabled={busy}>
              Insérer dans le brouillon
            </Button>
          </div>
          {preview && <div style={{ whiteSpace: "pre-wrap", userSelect: "text" }}>{summary}</div>}
        </>
      )}
      <History {...view} />
    </section>
  )
}
