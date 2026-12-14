import { Button, cssVar, IconButton, ListRow } from "@chatgpt-mod/ui"
import { useId } from "react"

import type { TicketProgress } from "../../tracking/board.ts"
import { Markdown } from "../markdown.tsx"
import {
  agentName,
  type Item,
  type PanelProps,
  preview,
  progressLabel,
  stateLabel,
  ticketLabel,
  ticketRef,
  waitingKind,
} from "../model.ts"
import {
  ErrorMessage,
  line,
  StepIcon,
  muted,
  QueueHelp,
  secondary,
  stack,
  truncate,
} from "../presentation.tsx"
import { Controls, ticketWarning, wrapButton } from "./actions.tsx"
import { contributionBadge, contributionDetail, isContributionCount } from "./contributions.tsx"
import { Edit } from "./editor.tsx"
import { specification } from "./timeline.tsx"

const phaseLabel = (progress: TicketProgress) => {
  if (progress.stopping === true) return "Arrêt en cours"
  const { state, phase } = progress
  const kind = waitingKind(progress)
  if (kind === "question") return "Question"
  if (kind === "specification") return "À valider"
  if (kind === "decision") return "À décider"
  if (state === "active" && phase !== "") return phase
  return stateLabel[state]
}

const cell = { ...truncate, paddingInlineEnd: 8 }
const pair = { display: "grid", alignItems: "center", minWidth: 0 }
const ticketColumns = {
  ...pair,
  flex: "62 1 330px",
  gridTemplateColumns: "minmax(0,1fr) minmax(min(108px,50%),38%)",
}
const activityColumns = {
  ...pair,
  ...secondary,
  flex: "38 1 205px",
  gridTemplateColumns: "minmax(min(90px,45%),36%) minmax(0,1fr)",
}

const rowDetail = (progress: TicketProgress) =>
  contributionDetail(progress) ?? progress.displayDetail ?? progress.detail

const Columns = ({ item }: { readonly item?: Item }) => {
  const detail = item === undefined ? "" : preview(rowDetail(item.progress))
  return (
    <span style={{ ...line, gap: "4px 0", minHeight: 26 }}>
      <span style={ticketColumns}>
        <span style={cell}>
          {item === undefined ? (
            "Ticket"
          ) : (
            <strong
              title={item.ticket.title}
              style={{ fontWeight: cssVar("font-weight-semibold") }}
            >
              {ticketLabel(item.ticket)}
            </strong>
          )}
        </span>
        <span style={{ ...line, ...cell, flexWrap: "nowrap" }}>
          {item === undefined ? (
            "Étape"
          ) : (
            <>
              <span
                role="img"
                aria-label={progressLabel(item.progress)}
                aria-hidden={item.progress.stopping}
              >
                <StepIcon state={item.progress.state} />
              </span>
              <span style={truncate} title={item.progress.phase}>
                {phaseLabel(item.progress)}
              </span>
              {item.progress.phase === specification &&
                !isContributionCount(item.progress) &&
                contributionBadge(item.progress)}
            </>
          )}
        </span>
      </span>
      <span style={activityColumns}>
        <span style={cell}>{item === undefined ? "Agent" : (agentName(item.progress) ?? "—")}</span>
        <span style={cell} title={detail}>
          {item === undefined ? "Dernière activité" : detail || "—"}
        </span>
      </span>
    </span>
  )
}

const rowHeader = { ...pair, gridTemplateColumns: "28px minmax(0,1fr)", paddingInlineStart: 4 }
const textInset = 40

export const ColumnNames = () => (
  <div
    style={{
      ...secondary,
      padding: "4px 8px",
      paddingInlineStart: textInset,
    }}
  >
    <Columns />
  </div>
)

const Steps = (progress: TicketProgress) => (
  <div style={{ ...line, gap: "8px 14px" }}>
    {progress.steps.map(({ state, label }) => (
      <span
        style={{
          ...line,
          gap: 6,
          color: state === "waiting" ? cssVar("caution-soft-text") : muted,
        }}
        key={label}
      >
        <span role="img" aria-label={stateLabel[state]}>
          <StepIcon state={state} />
        </span>
        {label}
        {label === specification && contributionBadge(progress)}
      </span>
    ))}
  </div>
)

interface RowProps extends PanelProps, Item {
  readonly onInspect?: (() => void) | undefined
}

const Details = ({ board, view, ticket, progress, onInspect }: RowProps) => {
  const decision = progress.state === "waiting"
  return (
    <div style={{ ...stack, padding: "6px 12px 14px", paddingInlineStart: textInset }}>
      {progress.steps.length > 0 && <Steps {...progress} />}
      {onInspect === undefined && (
        <>
          <Markdown text={rowDetail(progress) || ticket.body} />
          <ErrorMessage error={ticketWarning({ ticket, progress })} />
          <Controls board={board} view={view} ticket={ticket} progress={progress} />
        </>
      )}
      <QueueHelp view={view} progress={progress} />
      <div style={line}>
        {onInspect !== undefined && (
          <Button
            size="sm"
            style={wrapButton}
            color="primary"
            variant={decision ? "solid" : "soft"}
            onClick={onInspect}
          >
            {decision ? "Examiner la décision" : "Ouvrir l’inspecteur"}
          </Button>
        )}
        <Edit board={board} view={view} ticket={ticket} />
      </div>
    </div>
  )
}

export const Row = (props: RowProps) => {
  const { board, view, ticket, progress, onInspect } = props
  const detailsId = useId()
  const expanded = view.selected === ticket.id
  const toggle = () => {
    board.select(expanded ? null : ticket.id)
  }
  const inspect = () => {
    board.select(ticket.id)
    onInspect?.()
  }
  return (
    <div
      style={{
        borderRadius: expanded ? cssVar("radius-lg") : 0,
        background: expanded ? cssVar("fill-selected") : undefined,
      }}
    >
      <div style={rowHeader}>
        <IconButton
          icon={expanded ? "chevron-down" : "chevron-right"}
          label={(expanded ? "Replier " : "Déplier ") + ticketRef(ticket)}
          pill={false}
          tooltip={false}
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={toggle}
        />
        <ListRow
          label={<Columns item={{ ticket, progress }} />}
          onClick={onInspect === undefined ? toggle : inspect}
        />
      </div>
      <div id={detailsId} hidden={!expanded}>
        {expanded && <Details {...props} />}
      </div>
    </div>
  )
}
