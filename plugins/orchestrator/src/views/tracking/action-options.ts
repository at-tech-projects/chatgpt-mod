import type {
  MissionProgress,
  TicketAction,
  TicketState,
  TicketProgress,
} from "../../tracking/board.ts"
import { agentName, type Item, type PanelProps, ticketLabel } from "../model.ts"

export const labels = {
  start: "Lancer",
  steer: "Préciser à l’agent",
  pause: "Pause",
  resume: "Reprendre",
  approve: "Valider",
  reviewed: "Confirmer la validation",
  discuss: "Je veux en discuter",
  answer: "Répondre",
  correct: "Demander une correction",
  stop: "Arrêter",
  integrate: "Intégrer",
  restoreSaved: "Reprendre les modifications",
  discardSaved: "Repartir sans",
  delegateSaved: "Confier la réconciliation à l’agent",
  dropSaved: "Supprimer la sauvegarde",
}
export const titles = { ...labels, integrate: "Intégrer le ticket" }

export type Prompt = "correct" | "steer" | "stop" | "integrate" | "resume"

export const opensDialog = (action: TicketAction): action is Exclude<Prompt, "resume"> =>
  action === "steer" || action === "correct" || action === "stop" || action === "integrate"

export const promptTarget = ({ ticket, progress }: Item, mission?: MissionProgress) => {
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

/** The reviewed revision of a completed ticket. */
export const reviewedHead = ({ steps }: TicketProgress) => {
  const version = steps.find((step) => step.label === "Revue" && step.state === "done")?.proof
    ?.version
  return version !== undefined && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(version)
    ? version
    : undefined
}

// A completed ticket offers integration once, while its reviewed revision is known.
const finished = (progress: TicketProgress): readonly TicketAction[] =>
  progress.integrated === undefined && reviewedHead(progress) !== undefined ? ["integrate"] : []

const ongoing = ({ progress, view }: ControlsProps): readonly TicketAction[] => {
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

export const available = (props: ControlsProps): readonly TicketAction[] =>
  props.progress.state === "done" && props.progress.stopping !== true
    ? finished(props.progress)
    : ongoing(props)
