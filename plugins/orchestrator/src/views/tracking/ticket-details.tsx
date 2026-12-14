import { Badge, cssVar, Dialog, Icon, IconButton } from "@chatgpt-mod/ui"
import { useState } from "react"

import { meta } from "../../project/catalog.ts"
import { Markdown } from "../markdown.tsx"
import {
  agentName,
  type Item,
  type PanelProps,
  ticketLabel,
  progressLabel,
  stateLabel,
  blockReason,
} from "../model.ts"
import {
  ErrorMessage,
  heading,
  line,
  QueueHelp,
  secondary,
  stack,
  StepIcon,
} from "../presentation.tsx"
import { Archive, LinkedTickets } from "../project/relations.tsx"
import { Controls, ticketWarning, ApprovalSelection, TicketSaves } from "./actions.tsx"
import { AgentButton, TicketTimeline } from "./contributions.tsx"
import { Edit } from "./editor.tsx"

// An explicit project choice replaces the host's automatic choice for every agent request.
const Coordination = ({ view }: Pick<PanelProps, "view">) => {
  const session = view.protectedSession
  if (session?.status !== "guarded") return null
  if (typeof view.coordination !== "string") return <div>{session.reason}</div>
  return <div>La coordination utilise {view.coordination}, choisi dans les réglages du projet.</div>
}

const statusTitle = (
  { ticket, progress, visit }: Item & { visit?: (id: string) => void },
  state: Item["progress"]["state"],
) => {
  if (ticket.state === "closed" && progress.steps.length === 0) return "Fermé"
  if (visit && state === "ready" && progress.steps.length === 0) return "Prêt"
  return progressLabel(progress, state)
}

const TechnicalDetails = ({ ticket, progress, view }: Item & Pick<PanelProps, "view">) => {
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
          <Coordination view={view} />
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

const TicketStatus = (props: PanelProps & Item) => {
  const { view, ticket, progress } = props
  const blocked = blockReason(view, ticket.id)
  const state = blocked ? "blocked" : progress.state
  const agent = agentName(progress)
  const color = state === "waiting" ? "caution" : state === "blocked" ? "danger" : "secondary"
  return (
    <div style={{ ...line, ...secondary }}>
      <span role="status">
        <Badge color={color} pill>
          <StepIcon state={state} />{" "}
          {progress.stopping === true ? "Arrêt en cours" : statusTitle(props, state)}
        </Badge>
      </span>
      {agent !== null && (
        <span style={{ ...line, gap: 4 }}>
          <Icon name="user" size={14} /> {agent}
        </span>
      )}
      {props.board.projectOnly !== true && <AgentButton {...props} />}
    </div>
  )
}
const showDetail = (
  detail: string,
  state: Item["progress"]["state"],
  steps: Item["progress"]["steps"],
  phase: string,
) => detail !== "" && detail !== stateLabel[state] && !steps.some((s) => s.label === phase)

// Saves can list many files. They stay in the flow so that the sticky actions never cover the steps.
const Footer = (props: PanelProps & Item & { visit?: (id: string) => void }) => (
  <>
    <TicketSaves {...props} />
    <div
      style={{
        position: "sticky",
        bottom: 0,
        background: props.visit ? cssVar("surface-elevated-secondary") : cssVar("surface"),
      }}
    >
      <Controls {...props} saves={false} />
    </div>
  </>
)

export const TicketDetails = (props: PanelProps & Item & { visit?: (id: string) => void }) => {
  const { board, view, ticket, progress } = props
  const { detail, steps, phase } = progress
  const hidden = view.library !== undefined && meta(view.library.book, ticket.id)?.hidden === true
  const state = progress.state
  const extra = showDetail(detail, state, steps, phase)
  return (
    <section style={{ ...stack, paddingInline: 4, gap: 8 }}>
      <div style={{ ...line, flexWrap: "nowrap", alignItems: "flex-start", gap: 2 }}>
        <h3 style={{ ...heading, flex: 1, paddingBlock: 4 }}>{ticketLabel(ticket)}</h3>
        <TechnicalDetails ticket={ticket} progress={progress} view={view} />
        <Archive {...props} />
        {!hidden && <Edit board={board} view={view} ticket={ticket} />}
      </div>
      <TicketStatus {...props} />
      <ApprovalSelection {...props} />
      <LinkedTickets {...props} />
      <ErrorMessage error={ticketWarning(props)} />
      {ticket.body !== "" && (
        <details open={props.visit !== undefined}>
          <summary style={{ ...secondary, cursor: "pointer", paddingBlock: 4 }}>
            Description
          </summary>
          <Markdown text={ticket.body} />
        </details>
      )}
      {steps.length > 0 && <TicketTimeline {...props} />}
      {extra && <Markdown text={progress.displayDetail ?? detail} />}
      <QueueHelp view={view} progress={progress} />
      {board.projectOnly !== true && !hidden && <Footer {...props} />}
    </section>
  )
}
