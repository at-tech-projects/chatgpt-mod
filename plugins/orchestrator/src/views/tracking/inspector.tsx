import { useReadable } from "@chatgpt-mod/sdk"
import { Badge, Button, cssVar, Dialog, Icon, IconButton, ListRow, Tabs } from "@chatgpt-mod/ui"
import { useState } from "react"

import { Markdown } from "../markdown.tsx"
import {
  agentName,
  type BoardProps,
  type Item,
  itemsFor,
  type PanelProps,
  sourceKey,
  stateLabel,
  ticketLabel,
} from "../model.ts"
import {
  between,
  ErrorMessage,
  heading,
  line,
  LoadMore,
  muted,
  pane,
  QueueHelp,
  secondary,
  stack,
  Status,
  StepIcon,
} from "../presentation.tsx"
import { Controls, ticketWarning, wrapButton } from "./actions.tsx"
import { AgentButton, contributionBadge, TicketTimeline } from "./contributions.tsx"
import { Edit } from "./editor.tsx"
import { Add, TicketRow } from "./tickets.tsx"

const TechnicalDetails = ({ ticket, progress }: Item) => {
  const [open, setOpen] = useState(false)
  const agent = progress.agentId ?? progress.agent
  const reports = [...progress.steps, ...(progress.missions ?? [])]
  const raw = { ...secondary, whiteSpace: "pre-wrap" } as const
  const show = () => {
    setOpen(true)
  }
  return (
    <>
      <IconButton icon="code" label="Détails techniques" aria-haspopup="dialog" onClick={show} />
      <Dialog title="Détails techniques" open={open} onOpenChange={setOpen}>
        <div style={{ ...stack, userSelect: "text", overflowWrap: "anywhere" }}>
          <div>
            Ticket <code>{ticket.id}</code>
          </div>
          {agent !== null && (
            <div>
              Agent <code>{agent}</code>
            </div>
          )}
          {progress.detail !== (progress.displayDetail ?? progress.detail) &&
            !reports.some((step) => step.evidence.includes(progress.detail)) && (
              <div>{progress.detail}</div>
            )}
          {reports.map(({ label, evidence }) =>
            evidence === "" ? null : (
              <div key={label}>
                <strong>{label}</strong>
                <div style={raw}>{evidence}</div>
              </div>
            ),
          )}
          {progress.history.length > 0 && (
            <details>
              <summary style={{ cursor: "pointer" }}>Historique brut</summary>
              <div style={raw}>{progress.history.join("\n")}</div>
            </details>
          )}
        </div>
      </Dialog>
    </>
  )
}

const TicketDetails = (props: PanelProps & Item) => {
  const { board, view, ticket, progress } = props
  const { state, detail, steps, phase } = progress
  const agent = agentName(progress)
  const color = state === "waiting" ? "caution" : state === "blocked" ? "danger" : "secondary"
  const extra =
    detail !== "" && detail !== stateLabel[state] && !steps.some((s) => s.label === phase)
  return (
    <section style={{ ...stack, paddingInline: 4, gap: 8 }}>
      <div style={{ ...line, flexWrap: "nowrap", alignItems: "flex-start", gap: 2 }}>
        <h3 style={{ ...heading, flex: 1, paddingBlock: 4 }}>{ticketLabel(ticket)}</h3>
        <TechnicalDetails ticket={ticket} progress={progress} />
        <Edit board={board} view={view} ticket={ticket} />
      </div>
      <div style={{ ...line, ...secondary }}>
        <span role="status">
          <Badge color={color} pill>
            <StepIcon state={state} />{" "}
            {progress.stopping === true ? "Arrêt en cours" : stateLabel[state]}
          </Badge>
        </span>
        {agent !== null && (
          <span style={{ ...line, gap: 4 }}>
            <Icon name="user" size={14} /> {agent}
          </span>
        )}
        <AgentButton {...props} />
      </div>
      <ErrorMessage error={ticketWarning(props)} />
      {ticket.body !== "" && (
        <details>
          <summary style={{ ...secondary, cursor: "pointer", paddingBlock: 4 }}>
            Description
          </summary>
          <Markdown text={ticket.body} />
        </details>
      )}
      {steps.length > 0 && <TicketTimeline {...props} />}
      {extra && <Markdown text={progress.displayDetail ?? detail} />}
      <QueueHelp view={view} progress={progress} />
      <div
        style={{ position: "sticky", bottom: 0, paddingBottom: 8, background: cssVar("surface") }}
      >
        <Controls {...props} />
      </div>
    </section>
  )
}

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
              label={<TicketRow {...item} />}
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

const History = ({ progress, tickets }: PanelProps["view"]) => {
  const entries = progress.filter((entry) => entry.history.length > 0)
  if (entries.length === 0) return <div style={secondary}>Aucune activité pour le moment.</div>
  const labels = new Map(tickets.map((ticket) => [ticket.id, ticketLabel(ticket)]))
  return entries.map(({ id, history, visibleHistory }) => (
    <div key={id} style={{ ...stack, gap: 6 }}>
      <h3 style={heading}>{labels.get(id) ?? "Ticket hors liste"}</h3>
      <ol style={{ ...stack, gap: 6, margin: 0, paddingInlineStart: 20, color: muted }}>
        {(visibleHistory ?? history).map((event, index) => (
          <li key={index}>
            <Markdown text={event} />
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

export const Inspector = ({ board, onOverview }: InspectorProps) => {
  const view = useReadable(board.view)
  return (
    <section
      key={sourceKey(view)}
      style={{ ...pane, padding: "8px 10px 0", scrollPaddingBottom: 80 }}
      aria-label="Inspecteur"
    >
      <header style={{ ...between, marginBottom: 4, paddingInlineStart: 4 }}>
        <h2 style={heading}>Suivi</h2>
        <div style={{ ...line, gap: 2 }}>
          <Add board={board} view={view} compact />
          <IconButton
            icon="refresh"
            label="Actualiser"
            disabled={view.busy}
            onClick={board.refresh}
          />
          {onOverview !== undefined && (
            <IconButton icon="sidebar" label="Ouvrir le suivi" onClick={onOverview} />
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
                  {view.tickets.length}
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
