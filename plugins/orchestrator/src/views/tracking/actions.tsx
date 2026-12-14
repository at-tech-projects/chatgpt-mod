import { Button, cssVar, Dialog, TextArea } from "@chatgpt-mod/ui"
import { useState } from "react"

import { targetOf } from "../../agent/target.ts"
import { acceptsLaunch, type MissionProgress, type TicketAction } from "../../tracking/board.ts"
import { blockReason, executionBlock, sourceKey, ticketLabel } from "../model.ts"
import { ErrorMessage, line, stack } from "../presentation.tsx"
import {
  available,
  labels,
  opensDialog,
  type Prompt,
  promptTarget as target,
  ticketWarning,
  titles,
  type ControlsProps,
} from "./action-options.ts"
import { ReviewApproval } from "./approval.tsx"
import { IntegratedStatus, IntegrationPrompt } from "./integration.tsx"
import { needsChoice, pendingSave, SavedChoiceForm, SavesPanel } from "./saved-choice.tsx"

export { ApprovalSelection } from "./approval.tsx"
export { ticketWarning } from "./action-options.ts"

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

const steeringTarget = ({ view, ticket, missionId }: ControlsProps) => {
  const parent = view.protectedSession?.chatId
  return parent === undefined ? undefined : targetOf(view, parent, ticket.id, missionId)
}

const prepare = (props: ControlsProps, action: Prompt, mission?: MissionProgress) => {
  const missionId = action === "steer" ? props.missionId : mission?.id
  return {
    action,
    missionId,
    assignment: action === "steer" ? steeringTarget(props) : undefined,
    hint: mission && "La synthèse attendra la nouvelle contribution. Une note est obligatoire.",
    title: mission ? "Redemander une contribution" : titles[action],
    signature: signature(props, missionId),
    target:
      action === "stop" || action === "integrate"
        ? ticketLabel(props.ticket)
        : target(props, mission),
  }
}

type Request = ReturnType<typeof prepare>

interface PromptProps extends ControlsProps {
  readonly request: Request
  readonly close: () => void
  readonly reason: string
}

const actionBlock = (props: ControlsProps, action: TicketAction) => {
  const reason = executionBlock(props.view)
  if (reason !== "") return reason
  if (action === "start" && props.view.protectedSession?.coordinationAvailable === false)
    return "Actualisez la liste des modèles."
  if (action !== "start" && props.view.worktreesAvailable === false)
    return "Rétablissez l’accès au dépôt pour continuer."
  if (action === "pause" || action === "stop" || action === "integrate") return ""
  const blocked = blockReason(props.view, props.ticket.id)
  if (blocked) return blocked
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
    else if (action === "steer") {
      if (request.assignment === undefined) return
      board.act(ticket.id, action, text, missionId, request.assignment)
    } else if (missionId === undefined) board.act(ticket.id, action, text)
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

// A pending save turns Reprendre and Demander une correction into an explicit choice.
const RequestForm = (props: PromptProps) => {
  const { request, reason, close } = props
  const save = pendingSave(props.progress)
  if (request.action === "integrate")
    return <IntegrationPrompt {...props} reason={reason} close={close} />
  if (save && (request.action === "resume" || request.action === "correct"))
    return <SavedChoiceForm {...props} action={request.action} save={save} />
  return <PromptForm {...props} />
}

export const useTicketActions = (props: ControlsProps) => {
  const { board, view, ticket } = props
  const [request, setRequest] = useState<Request>()
  const close = () => {
    setRequest(undefined)
  }
  const run = (action: TicketAction, mission?: MissionProgress) => {
    if (board.view.get() !== view) return
    if (opensDialog(action) || (action === "resume" && needsChoice(props.progress, action)))
      setRequest(prepare(props, action, mission))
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
        <RequestForm
          {...props}
          request={request}
          reason={actionBlock(props, request.action) || warning}
          close={close}
        />
      )}
    </Dialog>
  )
  // Another launch can join the queue while one is in progress.
  const disabled = (action: TicketAction) =>
    (action === "start" ? !acceptsLaunch(view) : view.busy) ||
    actionBlock(props, action) !== "" ||
    (action === "steer" && steeringTarget(props) === undefined)
  return { run, dialog, disabled }
}

const canRestore = (props: ControlsProps, actions: readonly TicketAction[]) =>
  props.view.worktreesAvailable === false &&
  !actions.includes("start") &&
  actionBlock(props, "start") === ""
const launchStatus = ({ view, ticket }: ControlsProps) => {
  if (view.launching?.includes(ticket.id) === true) return "Lancement en cours…"
  if (view.queued?.includes(ticket.id) === true) return "Lancement prévu après celui en cours…"
  return ""
}
const TicketControls = (props: ControlsProps) => {
  const { ticket } = props
  const { run, dialog, disabled } = useTicketActions(props)
  const actions = available(props)
  const pending = launchStatus(props)
  if (pending) return <span role="status">{pending}</span>
  if (actions.length === 0) return null
  const restore = canRestore(props, actions)
  const buttons: readonly TicketAction[] = restore ? ["start", ...actions] : actions
  return (
    <div
      role="group"
      aria-label={"Actions pour " + ticketLabel(ticket)}
      style={{ ...line, gap: 4, paddingBlock: 6 }}
    >
      {buttons.map((action) => {
        if (action === "approve" && (props.progress.approval ?? "manual") !== "manual")
          return (
            <ReviewApproval
              key={JSON.stringify([ticket.id, ticket.version, props.progress.revision])}
              {...props}
              disabled={disabled(action)}
              correct={() => {
                run("correct")
              }}
            />
          )
        const primary = ["start", "approve", "resume"].includes(action)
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

/** Saves kept for the ticket. A sticky action bar shows them in the flow, before the bar. */
export const TicketSaves = ({ board, ticket, progress }: ControlsProps) =>
  progress.integrated === undefined ? (
    <SavesPanel board={board} ticketId={ticket.id} progress={progress} />
  ) : null

export const Controls = ({ saves = true, ...props }: ControlsProps & { saves?: boolean }) =>
  props.progress.integrated === undefined ? (
    <>
      {saves && <TicketSaves {...props} />}
      <TicketControls {...props} />
    </>
  ) : (
    <IntegratedStatus integration={props.progress.integrated} />
  )

export const wrapButton = {
  maxWidth: "100%",
  whiteSpace: "normal",
  height: "auto",
  minHeight: cssVar("control-size-xs"),
} as const
