import type { WorkflowEvent, WorkflowTask } from "@chatgpt-mod/sdk"

import { questionsOf } from "../batch/clarification.ts"
import type { Work } from "../batch/store.ts"
import {
  isMission,
  overBudget,
  active,
  correctionTarget,
  currentTask,
  jobId,
  labels,
  type Run,
} from "../batch/workflow.ts"
import { contributionCount, type TicketProgress, type TicketState } from "../tracking/board.ts"
import {
  opaqueReference,
  joinParts,
  plainText,
  proofBody,
  rawProof,
  reference,
  reportFields,
} from "./proof.ts"
import { savesRow } from "./saves.ts"

export const waitingOnOwner = (agent: string) => ({
  ...(opaqueReference.test(agent) && {
    displayDetail: "En attente de la libération du worktree de l’agent précédent.",
  }),
  detail: "En attente de la libération du worktree de l’agent " + agent + ".",
})

const states: Record<WorkflowTask["status"], TicketState> = {
  pending: "ready",
  running: "active",
  stopping: "active",
  input: "waiting",
  waiting: "waiting",
  succeeded: "done",
  failed: "blocked",
  exhausted: "blocked",
  cancelled: "cancelled",
}

const historyPrefix = (event: WorkflowEvent) => {
  const phase = "taskId" in event ? (labels[event.taskId] ?? event.taskId) : ""
  return "attempt" in event ? phase + " · essai " + String(event.attempt) : phase
}

const inputLine = (event: Extract<WorkflowEvent, { type: "ask" | "answer" }>, prefix: string) => {
  switch (event.type) {
    case "ask":
      return joinParts(
        prefix,
        "question",
        typeof event.result === "object" &&
          event.result !== null &&
          "question" in event.result &&
          typeof event.result.question === "string"
          ? event.result.question
          : "",
      )
    case "answer":
      return joinParts(prefix, "décision", event.answer)
  }
}
const proofLabel = (gate: string, by: string) =>
  gate === "approval" ? (by === "policy" ? "approbation automatique" : "approuvée") : "preuve"
const isQuestionEvent = (
  event: WorkflowEvent,
): event is Extract<WorkflowEvent, { type: "ask" | "answer" }> =>
  event.type === "ask" || event.type === "answer"
const historyLine = (event: WorkflowEvent, raw: boolean) => {
  const prefix = historyPrefix(event)
  if (isQuestionEvent(event)) return inputLine(event, prefix)
  switch (event.type) {
    case "pause":
      return "Pause"
    case "resume":
      return "Reprise"
    case "cancel":
      return "Arrêt demandé"
    case "start":
      return joinParts(prefix, reference(event.assignee, raw))
    case "stopped":
      return prefix + " · arrêté"
    case "succeed":
      return joinParts(
        prefix,
        reference(event.version, raw),
        proofBody(reportFields(event.result), raw),
      )
    case "fail":
      return joinParts(prefix, "échec", proofBody(reportFields(event.result), raw))
    case "prove":
      return [
        prefix,
        proofLabel(event.gate, event.by),
        reference(event.version, raw),
        reference(event.by, raw),
      ]
        .filter(Boolean)
        .join(" · ")
    case "correct":
    case "invalidate":
      return [prefix, "correction", event.reason].join(" · ")
  }
}

const stateOf = ({ run, problem }: Work, task: WorkflowTask | undefined): TicketState => {
  if (run.flow.status === "cancelled") return "cancelled"
  if (problem !== "") return "blocked"
  if (run.flow.status === "paused") return "paused"
  if (run.flow.status === "completed") return "done"
  return task ? states[task.status] : "blocked"
}

const detail = (run: Run, task: WorkflowTask | undefined) => {
  if (run.flow.status === "cancelling") return "Arrêt demandé, confirmation en attente."
  if (run.flow.status === "paused") return "En pause"
  if (run.flow.status === "cancelled") return "Arrêt confirmé"
  if (task === undefined) return "Terminé"
  if (task.status === "pending") return "En attente d’une place."
  if (task.status === "running") return "Tentative " + String(task.attempt)
  if (task.status === "input") return "Réponse attendue"
  const target = correctionTarget(run, task)
  const limit = overBudget(task) || (target !== undefined && overBudget(target))
  return [limit ? "Limite de corrections atteinte." : "", proofBody(reportFields(task.result))]
    .join(" ")
    .trim()
}

const describeTask = (run: Run, item: WorkflowTask, state = states[item.status]) => {
  const proof = {
    ...reportFields(item.result),
    ...(item.version !== null && { version: item.version }),
    verifiedCommit: item.id === "dev" && item.status === "succeeded",
  }
  return {
    label: labels[item.id] ?? item.id,
    state,
    attempt: item.attempt,
    proof,
    jobId: jobId(run, item),
    evidence: rawProof(proof),
    ...(item.assignee !== null && { agentId: item.assignee }),
  }
}

const missionRows = (run: Run) =>
  run.flow.tasks
    .filter((item) => isMission(item.id))
    .map((item) =>
      Object.assign(describeTask(run, item), {
        id: item.id,
        ...(item.assignee !== null && { agentId: item.assignee, jobId: jobId(run, item) }),
      }),
    )

const assignmentOf = (run: Run) => {
  const task = active(run)
  if (!task || isMission(task.id) || task.assignee === null) return {}
  return { agentId: task.assignee, jobId: jobId(run, task) }
}

const phaseOf = (task?: WorkflowTask) => {
  if (!task) return ""
  return isMission(task.id) ? "Spécification" : (labels[task.id] ?? task.id)
}

const preparingCount = (
  preparing: boolean,
  state: TicketState,
  run: Run,
  missions: ReturnType<typeof missionRows>,
) =>
  preparing && state === "active" && run.flow.status !== "cancelling"
    ? contributionCount(missions)
    : undefined

// The raw problem stays in the technical details. The card shows a sentence.
const details = (problem: string, run: Run, task: WorkflowTask | undefined) => {
  const shown = plainText(problem)
  return {
    detail: problem || detail(run, task),
    ...(shown !== problem && { displayDetail: shown }),
  }
}

export const progress = (work: Work): TicketProgress => {
  const { id, run, problem } = work
  const task = currentTask(run)
  const missions = missionRows(run)
  const preparing = task !== undefined && isMission(task.id)
  const state = stateOf(work, task)
  const contributions = preparingCount(preparing, state, run, missions)
  return {
    id,
    ...(contributions && { contributions }),
    revision: run.revision,
    ticketVersion: work.version,
    ...questionsOf(run),
    ...(run.approval && { approval: run.approval }),
    ...(run.integrated && { integrated: run.integrated }),
    ...savesRow(run),
    originalTitle: run.objective.split("\n", 1)[0] ?? "",
    ...(run.flow.status === "cancelling" && { stopping: true }),
    state,
    phase: phaseOf(task),
    agent: preparing ? null : (task?.assignee ?? null),
    ...(missions.length > 0 && { missions }),
    ...assignmentOf(run),
    ...details(problem, run, task),
    history: run.flow.events.map((event) => historyLine(event, true)),
    visibleHistory: run.flow.events.map((event) => historyLine(event, false)),
    steps: run.flow.tasks
      .filter((item) => !isMission(item.id))
      .map((item) => describeTask(run, item, item.id === "spec" && preparing ? state : undefined)),
  }
}
