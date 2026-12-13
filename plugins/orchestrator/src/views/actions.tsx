import { Button, cssVar, Dialog, TextArea } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { MissionProgress, TicketAction, TicketProgress, TicketState } from "../board.ts"
import {
  agentName,
  executionBlock,
  type Item,
  type PanelProps,
  sourceKey,
  ticketLabel,
} from "./model.ts"
import { ErrorMessage, line, stack } from "./presentation.tsx"

const commands: Record<TicketState, readonly TicketAction[]> = {
  ready: ["start"],
  active: ["steer", "pause", "stop"],
  waiting: ["approve", "correct", "stop"],
  blocked: ["resume", "correct", "stop"],
  paused: ["resume", "stop"],
  done: [],
  cancelled: [],
}

const labels = {
  start: "Lancer",
  steer: "Préciser à l’agent",
  pause: "Pause",
  resume: "Reprendre",
  approve: "Valider",
  correct: "Demander une correction",
  stop: "Arrêter",
}

interface ControlsProps extends Item, PanelProps {
  readonly missionId?: string | undefined
}

export const ticketWarning = ({ ticket, progress }: Item) => {
  if (ticket.version === "")
    return "Ticket indisponible. Le suivi local permet encore de suspendre ou d’arrêter le travail."
  return progress.ticketVersion !== undefined && progress.ticketVersion !== ticket.version
    ? "Le ticket a changé depuis le lancement. Ce suivi concerne une version antérieure."
    : ""
}

export const hasActiveAgent = (progress: TicketProgress, view: PanelProps["view"]) =>
  progress.state === "active" &&
  progress.stopping !== true &&
  progress.agent !== null &&
  progress.agentId !== undefined &&
  progress.agentId !== view.protectedSession?.chatId &&
  progress.steps.some((step) => step.label === progress.phase && step.state === "active")

const blockedActions = ({ missions, steps, phase }: TicketProgress): readonly TicketAction[] => {
  if (missions?.some((mission) => mission.state === "blocked") === true) return ["pause", "stop"]
  const step = steps.find((entry) => entry.label === phase)
  return step?.state === "blocked" && step.attempt > 0 && step.evidence.trim() !== ""
    ? commands.blocked
    : ["resume", "stop"]
}

const available = ({ progress, view }: ControlsProps): readonly TicketAction[] => {
  const { state, steps, phase } = progress
  if (progress.stopping === true) return []
  if (state === "ready" && steps.length > 0) return ["pause", "stop"]
  if (state === "blocked") return blockedActions(progress)
  if (state === "active" && !hasActiveAgent(progress, view)) return ["pause", "stop"]
  if (
    state === "waiting" &&
    !steps.some((step) => step.label === phase && step.state === "waiting")
  )
    return ["stop"]
  return commands[state]
}

type Prompt = "correct" | "steer" | "stop"

const target = ({ ticket, progress }: Item, mission?: MissionProgress) => {
  const step = mission ?? progress.steps.find((s) => s.label === progress.phase)
  const name = mission?.label ?? agentName(progress)
  return [
    ticketLabel(ticket),
    name === progress.phase ? null : name,
    progress.phase,
    step === undefined || step.attempt === 0 ? "" : "passage " + String(step.attempt),
  ]
    .filter(Boolean)
    .join(" · ")
}

const signature = ({ view, ticket, progress }: ControlsProps, missionId?: string) =>
  JSON.stringify([
    view.projectId,
    sourceKey(view),
    view.protectedSession?.chatId,
    ticket.id,
    ticket.version,
    progress.revision,
    progress.agentId,
    progress.jobId,
    progress.agent,
    progress.state,
    progress.phase,
    progress.steps,
    progress.missions?.find((mission) => mission.id === missionId),
  ])

const prepare = (props: ControlsProps, action: Prompt, mission?: MissionProgress) => {
  const missionId = action === "steer" ? props.missionId : mission?.id
  return {
    action,
    missionId,
    hint: mission && "La synthèse attendra la nouvelle contribution. Une note est obligatoire.",
    title: mission ? "Redemander une contribution" : labels[action],
    signature: signature(props, missionId),
    target: action === "stop" ? ticketLabel(props.ticket) : target(props, mission),
  }
}

type Request = ReturnType<typeof prepare>

const opensDialog = (action: TicketAction): action is Prompt =>
  action === "steer" || action === "correct" || action === "stop"

interface PromptProps extends ControlsProps {
  readonly request: Request
  readonly close: () => void
  readonly reason: string
}

const actionBlock = (props: ControlsProps, action: TicketAction) => {
  const reason = executionBlock(props.view)
  if (reason !== "") return reason
  if (action !== "start" && props.view.worktreesAvailable === false)
    return "Rétablissez l’accès au dépôt pour continuer."
  if (action === "pause" || action === "stop") return ""
  if (props.ticket.state === "closed") return "Ce ticket est fermé."
  return ticketWarning(props)
}

const PromptForm = (props: PromptProps) => {
  const { request, close, board, view, ticket, reason } = props
  const [note, setNote] = useState("")
  const { action, missionId } = request
  const stop = action === "stop"
  const text = note.trim()
  const disabled = view.busy || reason !== "" || (!stop && text === "")
  const confirm = () => {
    if (disabled || board.view.get() !== view) return
    if (stop) board.act(ticket.id, "stop")
    else if (missionId === undefined) board.act(ticket.id, action, text)
    else board.act(ticket.id, action, text, missionId)
    close()
  }
  return (
    <div style={{ ...stack, overflowWrap: "anywhere" }}>
      {stop ? (
        <span>Demander l’arrêt de ce ticket et conserver son historique ?</span>
      ) : (
        <TextArea
          label={action === "correct" ? "Correction demandée" : "Précision"}
          required
          value={note}
          description={request.hint}
          error={text === "" && note !== "" ? "Saisissez une note avant l’envoi." : undefined}
          onChange={setNote}
          rows={4}
        />
      )}
      <ErrorMessage error={reason} />
      <div style={{ ...line, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={close}>
          Annuler
        </Button>
        <Button
          color={stop ? "danger" : "primary"}
          variant="solid"
          onClick={confirm}
          disabled={disabled}
        >
          {stop ? "Confirmer l’arrêt" : "Envoyer"}
        </Button>
      </div>
    </div>
  )
}

export const useTicketActions = (props: ControlsProps) => {
  const { board, view, ticket } = props
  const [request, setRequest] = useState<Request>()
  const close = () => {
    setRequest(undefined)
  }
  const run = (action: TicketAction, mission?: MissionProgress) => {
    if (board.view.get() !== view) return
    if (opensDialog(action)) setRequest(prepare(props, action, mission))
    else board.act(ticket.id, action)
  }
  const stale = request && request.signature !== signature(props, request.missionId)
  const warning =
    stale === true ? "La cible a changé. Vérifiez le ticket et le passage avant de continuer." : ""
  const dialog = (
    <Dialog
      title={request?.title}
      description={<span style={{ overflowWrap: "anywhere" }}>{request?.target}</span>}
      open={request !== undefined}
      onOpenChange={close}
    >
      {request && (
        <PromptForm
          {...props}
          request={request}
          reason={actionBlock(props, request.action) || warning}
          close={close}
        />
      )}
    </Dialog>
  )
  const disabled = (action: TicketAction) => view.busy || actionBlock(props, action) !== ""
  return { run, dialog, disabled }
}

export const Controls = (props: ControlsProps) => {
  const { ticket } = props
  const { run, dialog, disabled } = useTicketActions(props)
  const actions = available(props)
  if (actions.length === 0) return null
  const restore =
    props.view.worktreesAvailable === false &&
    !actions.includes("start") &&
    actionBlock(props, "start") === ""
  const buttons: readonly TicketAction[] = restore ? ["start", ...actions] : actions
  return (
    <div
      role="group"
      aria-label={"Actions pour " + ticketLabel(ticket)}
      style={{ ...line, gap: 4, paddingBlock: 6 }}
    >
      {buttons.map((action) => {
        const primary = action === "start" || action === "approve" || action === "resume"
        const halt = action === "stop" || action === "pause"
        return (
          <Button
            key={action}
            size="sm"
            style={{ ...wrapButton, paddingInline: 8 }}
            aria-haspopup={opensDialog(action) ? "dialog" : undefined}
            disabled={disabled(action)}
            color={primary ? "primary" : "secondary"}
            variant={primary ? "solid" : halt ? "ghost" : "soft"}
            onClick={() => {
              run(action)
            }}
          >
            {restore && action === "start" ? "Rétablir l’accès" : labels[action]}
          </Button>
        )
      })}
      {dialog}
    </div>
  )
}

export const wrapButton = {
  maxWidth: "100%",
  whiteSpace: "normal",
  height: "auto",
  minHeight: cssVar("control-size-xs"),
} as const
