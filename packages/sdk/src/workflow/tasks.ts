import type {
  WorkflowDefinition,
  WorkflowError,
  WorkflowEvent,
  WorkflowState,
  WorkflowTask,
} from "./model.ts"

type Tasks = readonly WorkflowTask[]
type TaskEvent = Extract<typeof WorkflowEvent.Type, { taskId: string }>
type Rejection = WorkflowError["code"]

const pending = {
  status: "pending",
  assignee: null,
  result: null,
  version: null,
  proofs: Object.freeze([]),
} as const

export const initialTask = ({
  id,
  dependsOn = [],
  gates = [],
  maxCorrections = 1,
}: WorkflowDefinition["tasks"][number]): WorkflowTask => ({
  id,
  dependsOn,
  gates,
  maxCorrections,
  attempt: 0,
  ...pending,
})

export const available = (tasks: Tasks) => {
  const done = new Set(tasks.filter((task) => task.status === "succeeded").map((task) => task.id))
  return tasks.filter(
    (task) => task.status === "pending" && task.dependsOn.every((id) => done.has(id)),
  )
}

/** Eligible tasks in declaration order. No assignment or other side effect. */
export const readyTasks = (state: WorkflowState): Tasks =>
  state.status === "running" ? available(state.tasks) : []

export const stop = (task: WorkflowTask): WorkflowTask => {
  if (task.status === "running") return { ...task, status: "stopping" }
  if (task.status === "pending" || task.status === "input" || task.status === "waiting")
    return { ...task, status: "cancelled" }
  return task
}

const canRestart = (task: WorkflowTask) =>
  task.attempt - (task.clarifications ?? 0) <= task.maxCorrections

// Revocation must always clear stale work, even if a fresh assignment would exceed the budget.
const reset = (task: WorkflowTask): WorkflowTask => ({
  ...task,
  ...pending,
  status: canRestart(task) ? "pending" : "exhausted",
})

// Walk the whole dependency closure, including branches declared before their prerequisites.
const invalidateDependents = (tasks: Tasks, replacement: WorkflowTask): Tasks => {
  const affected = new Set([replacement.id])
  for (const id of affected) {
    for (const task of tasks) {
      if (task.dependsOn.includes(id)) affected.add(task.id)
    }
  }
  return tasks.map((task) => {
    if (task.id === replacement.id) return replacement
    if (!affected.has(task.id)) return task
    if (task.status === "running" || task.status === "stopping") return stop(task)
    return reset(task)
  })
}

const prove = (
  state: WorkflowState,
  task: WorkflowTask,
  event: Extract<TaskEvent, { type: "prove" }>,
): WorkflowTask | Rejection => {
  if (task.version !== event.version) return "StaleVersion"
  if (task.status !== "waiting" || !task.gates.includes(event.gate)) return "InvalidProof"
  if (task.proofs.some((proof) => proof.gate === event.gate)) return "InvalidProof"
  const reused = state.events.some(
    (previous) =>
      previous.type === "prove" &&
      previous.taskId === task.id &&
      previous.attempt === task.attempt &&
      previous.gate === event.gate &&
      previous.evidence === event.evidence,
  )
  if (reused) return "InvalidProof"
  const proofs = [...task.proofs, event]
  return { ...task, proofs, status: proofs.length === task.gates.length ? "succeeded" : "waiting" }
}

const finish = (
  state: WorkflowState,
  task: WorkflowTask,
  event: Extract<TaskEvent, { attempt: number; assignee: string }>,
): WorkflowTask | Rejection => {
  if (task.assignee !== event.assignee) return "WrongAssignee"
  if (event.type === "answer") {
    if (task.status !== "input") return "InvalidTransition"
    return { ...task, ...pending, clarifications: (task.clarifications ?? 0) + 1 }
  }
  if (event.type === "stopped") {
    if (task.status !== "stopping") return "InvalidTransition"
    return state.status === "cancelling" ? { ...task, status: "cancelled" } : reset(task)
  }
  if (task.status !== "running") return "InvalidTransition"
  if (event.type === "ask") return { ...task, status: "input", result: event.result }
  if (event.type === "fail") return { ...task, status: "failed", result: event.result }
  return {
    ...task,
    status: task.gates.length === 0 ? "succeeded" : "waiting",
    version: event.version,
    result: event.result,
  }
}

const updateTask = (
  state: WorkflowState,
  task: WorkflowTask,
  event: TaskEvent,
): WorkflowTask | Rejection => {
  if ("assignee" in event && "attempt" in event) return finish(state, task, event)
  switch (event.type) {
    case "start":
      if (!readyTasks(state).includes(task)) return "InvalidTransition"
      return { ...task, status: "running", attempt: task.attempt + 1, assignee: event.assignee }
    case "prove":
      return prove(state, task, event)
    case "invalidate": {
      const proofs = task.proofs.filter((proof) => proof.id !== event.proofId)
      if (proofs.length === task.proofs.length) return "InvalidProof"
      return { ...task, proofs, status: "waiting" }
    }
    case "correct":
      if (!["failed", "waiting", "succeeded"].includes(task.status)) return "InvalidTransition"
      if (!canRestart(task)) return "CorrectionLimit"
      return reset(task)
  }
}

export const applyTask = (state: WorkflowState, event: TaskEvent): Tasks | Rejection => {
  const task = state.tasks.find((candidate) => candidate.id === event.taskId)
  if (task === undefined) return "UnknownTask"
  if ("attempt" in event && event.attempt !== task.attempt) return "StaleAttempt"
  const next = updateTask(state, task, event)
  if (typeof next === "string") return next
  if (event.type === "correct" || event.type === "invalidate")
    return invalidateDependents(state.tasks, next)
  return state.tasks.map((candidate) => (candidate === task ? next : candidate))
}
