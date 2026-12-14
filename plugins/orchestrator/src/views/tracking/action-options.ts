import type { TicketAction, TicketState, TicketProgress } from "../../tracking/board.ts"
import type { Item, PanelProps } from "../model.ts"
const commands: Record<TicketState, readonly TicketAction[]> = {
  ready: ["start"],
  active: ["steer", "pause", "stop"],
  waiting: ["approve", "correct", "stop"],
  blocked: ["resume", "correct", "stop"],
  paused: ["resume", "stop"],
  done: [],
  cancelled: [],
}

export interface ControlsProps extends Item, PanelProps {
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

export const available = ({ progress, view }: ControlsProps): readonly TicketAction[] => {
  const { state, steps, phase } = progress
  if (progress.stopping === true) return []
  if (state === "waiting" && progress.questions !== undefined) return ["pause", "stop"]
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
