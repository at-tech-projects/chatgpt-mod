import type { AgentJob, AgentScope, WorkflowTask } from "@chatgpt-mod/sdk"

import { sourceKey, type Work } from "../batch/store.ts"
import { isMission, jobId, labels, requiresReadOnly, type Run } from "../batch/workflow.ts"
import {
  agentProgress,
  canDelegate,
  type AgentQuestion,
  type TicketProgress,
  type TrackingView,
} from "../tracking/board.ts"
export type Target = {
  readonly jobId: string
  readonly projectId: string
  readonly source: string
  readonly ticketVersion: string
  readonly chatId: string
  readonly ticketId: string
  readonly missionId?: string
  readonly agentId: string
  readonly phase: string
  readonly attempt: number
  readonly title: string
}
const waitingStep = (progress: TicketProgress, question: AgentQuestion) => {
  const { taskId } = question
  const label = labels[taskId] ?? taskId
  const step = isMission(taskId)
    ? progress.missions?.find((item) => item.id === taskId)
    : progress.steps.find((item) => item.label === label)
  if (step?.state !== "waiting" || step.label !== label) return
  return step.attempt === question.attempt && assigned(step, question) ? step : undefined
}

const assignedStep = (progress: TicketProgress, missionId?: string) => {
  if (progress.state === "waiting") {
    const question = progress.questions?.find((item) => item.taskId === missionId)
    if (question) return waitingStep(progress, question)
  }
  const task = agentProgress(progress, missionId)
  if (task?.state !== "active") return
  const step = task.steps.find((item) => item.label === task.phase && item.state === "active")
  return step && assigned(step, task) ? step : undefined
}

const assigned = (
  step: { agentId?: string; jobId?: string },
  task: { agentId?: string; jobId?: string },
) => step.agentId === task.agentId && step.jobId === task.jobId
type Ticket = TrackingView["tickets"][number]
const eligibleTicket = (
  ticket: Ticket | undefined,
  version: string | undefined,
): ticket is Ticket =>
  ticket?.state === "open" && ticket.version !== "" && ticket.version === version
export const targetOf = (
  view: TrackingView,
  chatId: string,
  ticketId: string,
  missionId?: string,
): Target | undefined => {
  if (view.protectedSession?.chatId !== chatId || !canDelegate(view.protectedSession)) return
  const ticket = view.tickets.find((t) => t.id === ticketId)
  const progress = view.progress.find((item) => item.id === ticketId)
  if (!progress || progress.stopping === true || !eligibleTicket(ticket, progress.ticketVersion))
    return
  const step = assignedStep(progress, missionId)
  if (step?.agentId === undefined || step.jobId === undefined || step.agentId === chatId) return
  return {
    source: sourceKey(view.source),
    ticketVersion: ticket.version,
    chatId,
    projectId: view.projectId,
    ticketId,
    agentId: step.agentId,
    jobId: step.jobId,
    ...(missionId !== undefined && { missionId }),
    phase: step.label,
    attempt: step.attempt,
    title: ticket.title,
  }
}

export const sameAttempt = (a: Target | undefined, b: Target) =>
  a !== undefined &&
  a.projectId === b.projectId &&
  a.chatId === b.chatId &&
  a.source === b.source &&
  a.ticketVersion === b.ticketVersion &&
  a.ticketId === b.ticketId &&
  a.missionId === b.missionId &&
  a.jobId === b.jobId &&
  a.agentId === b.agentId &&
  a.attempt === b.attempt &&
  a.phase === b.phase

export const matchesJob = (task: WorkflowTask, run: Run, job: AgentJob, scope: AgentScope) =>
  job.id === jobId(run, task) &&
  job.agentId === task.assignee &&
  job.parentId === scope.chatId &&
  (!requiresReadOnly(task) || job.readOnly === true)

export const matchesAssignment = (target: Target, run: Run, task: WorkflowTask) =>
  target.jobId === jobId(run, task) &&
  target.agentId === task.assignee &&
  target.phase === (labels[task.id] ?? task.id) &&
  target.attempt === task.attempt

export const matchesWork = (target: Target, scope: AgentScope, work: Work, missionId?: string) =>
  target.projectId === scope.projectId &&
  target.chatId === scope.chatId &&
  target.source === work.source &&
  target.ticketId === work.id &&
  target.ticketVersion === work.version &&
  target.missionId === missionId

const inContext = (view: TrackingView, focus: Target) =>
  view.protectedSession?.chatId === focus.chatId &&
  canDelegate(view.protectedSession) &&
  view.projectId === focus.projectId &&
  sourceKey(view.source) === focus.source
// A regular task can start with an unqualified focus and then ask a question.
const focusedQuestion = (view: TrackingView, focus: Target, source: TicketProgress) => {
  if (source.state !== "waiting") return
  const question = source.questions?.find(
    (item) => assigned(item, focus) && item.attempt === focus.attempt,
  )
  if (!question) return
  const missionId = focus.missionId ?? question.taskId
  const target = targetOf(view, focus.chatId, focus.ticketId, missionId)
  return target && question.taskId === missionId && sameAttempt(target, { ...focus, missionId })
    ? { question, target }
    : undefined
}

const acknowledgedAnswer = (source: TicketProgress, focus: Target) =>
  source.answers?.find((item) => assigned(item, focus))
const sameStep = (
  step: { label: string; attempt: number; agentId?: string; jobId?: string },
  focus: Target,
) => step.label === focus.phase && step.attempt === focus.attempt && assigned(step, focus)
const focusTicket = (view: TrackingView, focus: Target) =>
  view.tickets.find((entry) => entry.id === focus.ticketId && entry.version === focus.ticketVersion)
export const focusedAttempt = (view: TrackingView, focus: Target) => {
  if (!inContext(view, focus)) return {}
  const ticket = focusTicket(view, focus)
  if (!ticket) return {}
  const source = view.progress.find((entry) => entry.id === focus.ticketId)
  if (source?.ticketVersion !== focus.ticketVersion) return {}
  if (source.stopping === true) return { stopping: true }
  const acknowledged = acknowledgedAnswer(source, focus)
  if (acknowledged) return { acknowledged }
  const pending = focusedQuestion(view, focus, source)
  if (pending) return { pending: { ...pending, ticket, progress: source } }
  const progress = agentProgress(source, focus.missionId)
  if (!progress) return {}
  const step = progress.steps.find((entry) => sameStep(entry, focus))
  if (!step) return {}
  if (step.state !== "active") return { proof: { progress, step } }
  if (sameAttempt(targetOf(view, focus.chatId, focus.ticketId, focus.missionId), focus))
    return { active: { ticket, progress } }
  return {}
}
