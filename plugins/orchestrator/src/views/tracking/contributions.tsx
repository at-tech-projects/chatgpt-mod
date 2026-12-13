import { Badge, Button, cssVar } from "@chatgpt-mod/ui"
import { useId, useState } from "react"

import {
  agentProgress,
  canDelegate,
  contributionCount,
  type MissionProgress,
  type TicketProgress,
} from "../../tracking/board.ts"
import { type Item, type PanelProps, stateLabel } from "../model.ts"
import { between, line, secondary, stack, StepIcon } from "../presentation.tsx"
import { hasActiveAgent } from "./action-options.ts"
import { useTicketActions, wrapButton } from "./actions.tsx"
import { specification, StepContent, Timeline } from "./timeline.tsx"

export const isContributionCount = ({ contributions }: TicketProgress) =>
  contributions !== undefined

const countLabel = ({ received, total }: ReturnType<typeof contributionCount>) =>
  String(received) + "/" + String(total)

export const contributionDetail = ({ contributions }: TicketProgress) =>
  contributions === undefined ? undefined : countLabel(contributions) + " contributions"

export const contributionBadge = ({ missions }: TicketProgress) => {
  if (!missions || missions.length === 0) return
  const count = countLabel(contributionCount(missions))
  const label = "Contributions reçues · " + count
  return (
    <span role="img" aria-label={label} title={label} style={{ flexShrink: 0 }}>
      <Badge size="sm" icon="user">
        {count}
      </Badge>
    </span>
  )
}

const canRequest = ({ state, steps, phase, agentId, missions }: TicketProgress) => {
  if (phase !== specification || agentId !== undefined) return false
  if (state === "paused" || state === "cancelled" || state === "done") return false
  const synthesis = steps.find((step) => step.label === specification)?.state
  // The step also reports "active" while specialists are preparing the synthesis.
  if (synthesis === "active")
    return missions?.some((mission) => mission.state === "active") === true
  return synthesis !== undefined && ["ready", "waiting", "blocked"].includes(synthesis)
}

type AgentProps = PanelProps & Item & { readonly mission?: MissionProgress }

export const AgentButton = ({ board, view, ticket, progress, mission }: AgentProps) => {
  const { openAgent } = board
  const task = agentProgress(progress, mission?.id)
  if (!openAgent || !task || !hasActiveAgent(task, view)) return null
  const open = () => {
    if (board.view.get() !== view) return
    if (mission) openAgent(ticket.id, mission.id)
    else openAgent(ticket.id)
  }
  return (
    <Button
      size="sm"
      color={mission ? "primary" : "secondary"}
      variant="ghost"
      icon="eye"
      aria-label={mission ? "Voir l’agent · " + mission.label : undefined}
      disabled={!canDelegate(view.protectedSession)}
      onClick={open}
    >
      Voir l’agent
    </Button>
  )
}

type MissionProps = PanelProps & Item & { readonly mission: MissionProgress }

const RequestContribution = (props: MissionProps) => {
  const { mission } = props
  const { run, dialog, disabled } = useTicketActions(props)
  return (
    <>
      <Button
        size="sm"
        color="primary"
        variant="ghost"
        icon="refresh"
        aria-haspopup="dialog"
        aria-label={"Redemander une contribution · " + mission.label}
        disabled={disabled("correct")}
        onClick={() => {
          run("correct", mission)
        }}
      >
        Redemander
      </Button>
      {dialog}
    </>
  )
}

const Mission = (props: MissionProps) => {
  const { progress, mission } = props
  const { state } = mission
  const retry =
    (state === "done" || state === "blocked") && progress.stopping !== true && canRequest(progress)
  return (
    <li>
      <StepContent key={mission.attempt} step={mission} current={false} detail="">
        <div style={{ ...between, ...secondary, gap: 4 }}>
          <span style={{ ...line, gap: 6 }}>
            <StepIcon state={state} /> {stateLabel[state]}
          </span>
          <AgentButton {...props} />
          {retry && <RequestContribution {...props} />}
        </div>
      </StepContent>
    </li>
  )
}

const Contributions = (props: PanelProps & Item) => {
  const { missions, phase } = props.progress
  const [open, toggle] = useState(phase === specification)
  const listId = useId()
  if (!missions || missions.length === 0) return null
  return (
    <div style={{ ...stack, gap: 4, marginTop: 4 }}>
      <Button
        size="sm"
        color="primary"
        variant="ghost"
        style={{ ...wrapButton, justifySelf: "start", paddingInline: 6 }}
        trailingIcon={open ? "chevron-up" : "chevron-down"}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          toggle(!open)
        }}
      >
        Contributions reçues <Badge size="sm">{countLabel(contributionCount(missions))}</Badge>
      </Button>
      {open && (
        <ul
          id={listId}
          aria-label="Spécialistes"
          style={{
            ...stack,
            listStyle: "none",
            margin: 0,
            padding: "8px 10px",
            background: cssVar("fill-hover"),
            borderRadius: cssVar("radius-lg"),
          }}
        >
          {missions.map((mission) => (
            <Mission key={mission.id} {...props} mission={mission} />
          ))}
        </ul>
      )}
    </div>
  )
}

export const TicketTimeline = (props: PanelProps & Item) => {
  const { progress } = props
  const detail = isContributionCount(progress) ? "" : (progress.displayDetail ?? progress.detail)
  return (
    <Timeline {...progress} detail={detail} specificationContent={<Contributions {...props} />} />
  )
}
