import { Button, cssVar, Sheet } from "@chatgpt-mod/ui"
import { useMemo, useState } from "react"

import {
  itemsFor,
  type PanelProps,
  type Item,
  blockReason,
  countLabel,
  ticketLabel,
  preview,
} from "../model.ts"
import {
  ErrorMessage,
  surface,
  between,
  line,
  secondary,
  stack,
  StepIcon,
  truncate,
} from "../presentation.tsx"
import { Controls } from "./actions.tsx"
import { AgentButton, contributionDetail } from "./contributions.tsx"
import { phaseLabel } from "./root-tickets.ts"
import { TicketDetails } from "./ticket-details.tsx"

// Keep the sheet on the requested ticket even if the next reply suggests another one.
const RootDetails = ({ board, view, id }: PanelProps & { id: string }) => {
  const [trail, visit] = useState<string[]>([])
  return (
    <>
      <Button
        size="sm"
        variant="soft"
        aria-haspopup="dialog"
        onClick={() => {
          if (board.view.get() === view) visit([id])
        }}
      >
        Voir la fiche
      </Button>
      <DetailsSheet board={board} view={view} trail={trail} visit={visit} />
    </>
  )
}

interface SheetProps extends PanelProps {
  trail: string[]
  visit: (ids: string[]) => void
}

const DetailsSheet = ({ board, view, trail, visit }: SheetProps) => {
  const target = trail.at(-1)
  const item =
    target === undefined ? undefined : itemsFor(view).find((row) => row.ticket.id === target)
  const archived =
    target === undefined || item
      ? undefined
      : itemsFor(view, true).find((row) => row.ticket.id === target)
  const shown = item ?? archived
  const close = () => {
    visit([])
  }
  const sheetBoard = useMemo(() => {
    const { openAgent } = board
    if (!openAgent) return board
    return {
      ...board,
      openAgent: (ticket: string, mission?: string) => {
        visit([])
        openAgent(ticket, mission)
      },
    }
  }, [board, visit])

  return (
    <Sheet
      open={shown !== undefined}
      width={480}
      title={archived ? "Ticket archivé" : "Fiche du ticket"}
      onOpenChange={close}
    >
      <div style={surface}>
        {trail.length > 1 && <Back trail={trail} visit={visit} />}
        <ErrorMessage error={view.error} />
        {shown && (
          <TicketDetails
            key={shown.ticket.id}
            {...shown}
            board={sheetBoard}
            view={view}
            visit={(next) => {
              visit([...trail, next])
            }}
          />
        )}
      </div>
    </Sheet>
  )
}

const Back = ({ trail, visit }: Pick<SheetProps, "trail" | "visit">) => (
  <Button
    size="sm"
    variant="ghost"
    icon="arrow-left"
    onClick={() => {
      visit(trail.slice(0, -1))
    }}
  >
    Retour au ticket
  </Button>
)

interface DetailProps extends PanelProps {
  current: Item | undefined
  multiple: boolean
  choose: () => void
}

const explanation = (progress: Item["progress"]) =>
  progress.state === "waiting" || progress.state === "blocked"
    ? (progress.displayDetail ?? progress.detail)
    : ""

const progressLabel = (progress: Item["progress"]) => {
  const done = progress.steps.filter((step) => step.state === "done").length
  return (
    contributionDetail(progress) ??
    (done > 0 ? countLabel(done, "étape validée", "étapes validées") : "")
  )
}

const caption = (current: Item, multiple: boolean, blocked: string) => {
  const { progress } = current
  const { state, phase } = progress
  const status = blocked ? "Bloqué" : phaseLabel(current)
  return [
    multiple && status,
    state !== "done" && phase !== status && phase,
    progressLabel(progress),
  ]
    .filter(Boolean)
    .join(" · ")
}

const Context = ({ current, view, multiple }: DetailProps) => {
  if (!current) return <span style={secondary}>Sélectionnez le ticket à piloter.</span>
  const { ticket, progress } = current
  const blocked = blockReason(view, ticket.id)
  const summary = caption(current, multiple, blocked)
  const excerpt = blocked || explanation(progress)
  if (!multiple && !summary && !excerpt) return null
  const title = ticketLabel(ticket)
  return (
    <div style={{ ...stack, flex: "1 1 160px", minWidth: 0, gap: 2 }}>
      {multiple && (
        <div style={{ ...line, flexWrap: "nowrap" }}>
          <StepIcon state={blocked ? "blocked" : progress.state} />
          <span style={{ ...truncate, fontWeight: cssVar("font-weight-medium") }} title={title}>
            {title}
          </span>
        </div>
      )}
      {summary && <span style={secondary}>{summary}</span>}
      {excerpt && (
        <span
          style={{
            ...secondary,
            ...truncate,
            userSelect: "text",
          }}
        >
          {preview(excerpt)}
        </span>
      )}
    </div>
  )
}

const Commands = ({ current, board, view }: PanelProps & { current: Item }) => {
  const guarded = view.protectedSession?.status === "guarded"
  return (
    <div style={{ ...line, gap: 4 }}>
      {guarded && (current.ticket.state === "open" || current.progress.steps.length > 0) && (
        <Controls key={current.ticket.id} board={board} view={view} {...current} />
      )}
      <AgentButton board={board} view={view} {...current} />
    </div>
  )
}

export const TicketFocus = (props: DetailProps) => {
  const { board, view, current, multiple, choose } = props
  const divider = "1px solid " + cssVar("border")
  return (
    <div style={{ borderTop: divider, padding: "8px 12px" }}>
      <div style={between}>
        <Context {...props} />
        {!multiple && current && <Commands board={board} view={view} current={current} />}
        <div style={{ ...line, gap: 4 }}>
          {multiple && (
            <Button
              size="sm"
              variant="ghost"
              trailingIcon="chevron-down"
              aria-haspopup="dialog"
              disabled={view.busy}
              onClick={choose}
            >
              Choisir un ticket
            </Button>
          )}
          {current && <RootDetails board={board} view={view} id={current.ticket.id} />}
        </div>
      </div>
      {multiple && current && <Commands board={board} view={view} current={current} />}
    </div>
  )
}
