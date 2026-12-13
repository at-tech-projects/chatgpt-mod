import type { WorkflowEvent, WorkflowTask } from "@chatgpt-mod/sdk"
import type { Schema } from "effect"

import type { Work } from "./batch-journal.ts"
import type { TicketProgress, TicketState } from "./board.ts"
import {
  isMission,
  active,
  correctionTarget,
  currentTask,
  jobId,
  labels,
  type Run,
} from "./journal.ts"

const states: Record<WorkflowTask["status"], TicketState> = {
  pending: "ready",
  running: "active",
  stopping: "active",
  waiting: "waiting",
  succeeded: "done",
  failed: "blocked",
  exhausted: "blocked",
  cancelled: "cancelled",
}

const evidence = (result: Schema.Json) => {
  if (result === null || typeof result !== "object") return ""
  const description =
    "error" in result ? result["error"] : "evidence" in result ? result["evidence"] : ""
  const command = "command" in result ? result["command"] : ""
  const turn = "turnId" in result ? result["turnId"] : ""
  return [description, command, turn]
    .filter((part): part is string => typeof part === "string" && part !== "")
    .join(" · ")
}

const historyPrefix = (event: WorkflowEvent) => {
  const phase = "taskId" in event ? (labels[event.taskId] ?? event.taskId) : ""
  return "attempt" in event ? phase + " · essai " + String(event.attempt) : phase
}

const historyLine = (event: WorkflowEvent) => {
  const prefix = historyPrefix(event)
  switch (event.type) {
    case "pause":
      return "Pause"
    case "resume":
      return "Reprise"
    case "cancel":
      return "Arrêt demandé"
    case "start":
      return prefix + " · " + event.assignee
    case "stopped":
      return prefix + " · arrêté"
    case "succeed":
      return [prefix, event.version, evidence(event.result)].join(" · ")
    case "fail":
      return [prefix, "échec", evidence(event.result)].join(" · ")
    case "prove":
      return [
        prefix,
        event.gate === "approval" ? "approuvée" : "preuve",
        event.version,
        event.by,
      ].join(" · ")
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
  const target = correctionTarget(run, task)
  const limit =
    task.attempt > task.maxCorrections ||
    (target !== undefined && target.attempt > target.maxCorrections)
  return [limit ? "Limite de corrections atteinte." : "", evidence(task.result)].join(" ").trim()
}

const describeTask = (item: WorkflowTask, state = states[item.status]) => ({
  label: labels[item.id] ?? item.id,
  state,
  attempt: item.attempt,
  evidence: [
    item.version,
    item.id === "dev" && item.status === "succeeded"
      ? "Commit local vérifié. Rapport de l’agent avant vérification"
      : "",
    evidence(item.result),
  ]
    .filter(Boolean)
    .join(" · "),
})

const missionRows = (run: Run) =>
  run.flow.tasks
    .filter((item) => isMission(item.id))
    .map((item) =>
      Object.assign(describeTask(item), {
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

export const progress = (work: Work): TicketProgress => {
  const { id, run, problem } = work
  const task = currentTask(run)
  const missions = missionRows(run)
  const preparing = task !== undefined && isMission(task.id)
  const state = stateOf(work, task)
  const received = missions.filter((mission) => mission.state === "done").length
  return {
    id,
    revision: run.revision,
    ticketVersion: work.version,
    originalTitle: run.objective.split("\n", 1)[0] ?? "",
    ...(run.flow.status === "cancelling" && { stopping: true }),
    state,
    phase: phaseOf(task),
    agent: preparing ? null : (task?.assignee ?? null),
    ...(missions.length > 0 && { missions }),
    ...assignmentOf(run),
    detail:
      preparing && state === "active" && run.flow.status !== "cancelling"
        ? String(received) + "/" + String(missions.length) + " contributions"
        : problem || detail(run, task),
    history: run.flow.events.map(historyLine),
    steps: run.flow.tasks
      .filter((item) => !isMission(item.id))
      .map((item) => describeTask(item, item.id === "spec" && preparing ? state : undefined)),
  }
}
