import { useReadable } from "@chatgpt-mod/sdk"
import { Badge, Button, IconButton, ListRow, Tabs } from "@chatgpt-mod/ui"
import { useState } from "react"

import { Markdown } from "../markdown.tsx"
import {
  blockReason,
  type BoardProps,
  itemsFor,
  type PanelProps,
  sourceKey,
  ticketLabel,
} from "../model.ts"
import {
  between,
  heading,
  line,
  LoadMore,
  muted,
  pane,
  secondary,
  stack,
  Status,
} from "../presentation.tsx"
import { wrapButton } from "./actions.tsx"
import { contributionBadge } from "./contributions.tsx"
import { TicketDetails } from "./ticket-details.tsx"
import { Add, TicketRow } from "./tickets.tsx"

const Tickets = ({ board, view }: PanelProps) => {
  const items = itemsFor(view)
  const current = items.find((item) => item.ticket.id === view.selected) ?? items[0]
  return (
    <div style={stack}>
      {items.length === 0 && (
        <div role="status" style={secondary}>
          {view.busy ? "Chargement des tickets…" : "Ajoutez un ticket pour commencer le suivi."}
        </div>
      )}
      {(items.length > 1 || view.more) && (
        <div style={{ maxHeight: "min(38vh, 240px)", overflow: "auto" }}>
          {items.map((item) => (
            <ListRow
              key={item.ticket.id}
              selected={item === current}
              label={<TicketRow {...item} reason={blockReason(view, item.ticket.id)} />}
              meta={contributionBadge(item.progress)}
              onClick={() => {
                board.select(item.ticket.id)
              }}
            />
          ))}
          <LoadMore board={board} view={view} />
        </div>
      )}
      {current !== undefined && (
        <TicketDetails key={current.ticket.id} board={board} view={view} {...current} />
      )}
    </div>
  )
}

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

const Activity = ({ board: { insertSummary: insert }, view }: PanelProps) => {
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

type InspectorProps = BoardProps & { readonly onOverview?: () => void }

const InspectorTitle = ({ view }: Pick<PanelProps, "view">) => (
  <div style={{ ...line, gap: 6 }}>
    <h2 style={heading}>Suivi</h2>
    {view.protectedSession?.status === "guarded" && (
      <span
        role="status"
        title="La discussion coordonne le travail. Le développement se fait dans une copie dédiée."
      >
        <Badge size="sm" icon="lock" pill>
          Contrôle local actif
        </Badge>
      </span>
    )}
  </div>
)
export const Inspector = ({ board, onOverview }: InspectorProps) => {
  const view = useReadable(board.view)
  return (
    <section
      key={sourceKey(view)}
      style={{ ...pane, padding: "8px 10px 0", scrollPaddingBottom: 80 }}
      aria-label="Inspecteur"
    >
      <header style={{ ...between, marginBottom: 4, paddingInlineStart: 4 }}>
        <InspectorTitle view={view} />
        <div style={{ ...line, gap: 2 }}>
          <Add board={board} view={view} compact />
          <IconButton
            icon="refresh"
            label="Actualiser"
            disabled={view.busy}
            onClick={board.refresh}
          />
          {onOverview !== undefined && (
            <IconButton icon="board" label="Voir tous les tickets" onClick={onOverview} />
          )}
        </div>
      </header>
      <Status board={board} view={view} />
      <Tabs
        label="Inspecteur"
        items={[
          {
            value: "tickets",
            label: (
              <>
                Tickets{" "}
                <Badge size="sm" pill>
                  {itemsFor(view).length}
                </Badge>
              </>
            ),
            content: <Tickets board={board} view={view} />,
          },
          { value: "activity", label: "Activité", content: <Activity board={board} view={view} /> },
        ]}
      />
    </section>
  )
}
