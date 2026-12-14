import { Result, Schema } from "effect"

import {
  WorkflowDefinition,
  WorkflowError,
  WorkflowEvent,
  type WorkflowResult,
  type WorkflowState,
  type WorkflowTask,
} from "./model.ts"
import { applyTask, available, initialTask, readyTasks, stop } from "./tasks.ts"

export {
  readyTasks,
  WorkflowDefinition,
  WorkflowError,
  WorkflowEvent,
  type WorkflowResult,
  type WorkflowState,
  type WorkflowTask,
}

/** Running and stopping tasks both occupy capacity, including during a pause. */
export const assignedTasks = (state: WorkflowState) =>
  state.tasks.filter((task) => task.status === "running" || task.status === "stopping")

/** Recompute after each accepted assignment. Already launched attempts break ties after occupancy. */
export const nextWorkflowTask = (
  states: readonly WorkflowState[],
  limit: number,
  eligible: (state: WorkflowState, task: WorkflowTask) => boolean = () => true,
) => {
  if (!Number.isSafeInteger(limit) || limit < 1) return
  let capacity = limit
  let best: { state: WorkflowState; task: WorkflowTask; active: number; starts: number } | undefined
  for (const state of states) {
    const active = assignedTasks(state).length
    capacity -= active
    if (capacity <= 0) return
    const task = readyTasks(state).find((candidate) => eligible(state, candidate))
    if (!task) continue
    const starts = state.tasks.reduce((total, item) => total + item.attempt, 0)
    if (!best || active < best.active || (active === best.active && starts < best.starts))
      best = { state, task, active, starts }
  }
  return best && { state: best.state, task: best.task }
}

type Tasks = readonly WorkflowTask[]
type Rejection = WorkflowError["code"]

const strict = { onExcessProperty: "error" } as const
const decodeDefinition = Schema.decodeUnknownResult(WorkflowDefinition, strict)
const decodeEvent = Schema.decodeUnknownResult(WorkflowEvent, strict)
const reject = (revision: number, code: Rejection) =>
  Result.fail(new WorkflowError({ revision, code }))

// A missing dependency, duplicate id or cycle prevents reaching every task exactly once.
const validGraph = (tasks: Tasks) => {
  const reachable = new Set<string>()
  let previous: number
  do {
    previous = reachable.size
    for (const task of tasks) {
      if (task.dependsOn.every((id) => reachable.has(id))) reachable.add(task.id)
    }
  } while (previous !== reachable.size)
  return reachable.size === tasks.length
}

export const createWorkflow = (definition: WorkflowDefinition): WorkflowResult => {
  const decoded = decodeDefinition(definition)
  if (Result.isFailure(decoded)) return reject(0, "InvalidDefinition")
  const { runId, tasks: specs } = decoded.success
  const tasks = specs.map(initialTask)
  if (!validGraph(tasks)) return reject(0, "InvalidDefinition")
  return Result.succeed({ runId, revision: 0, status: "running", tasks, events: [] })
}

const apply = (state: WorkflowState, event: typeof WorkflowEvent.Type): Tasks | Rejection => {
  const { tasks, status } = state
  if (status === "cancelled" || (status === "cancelling" && event.type !== "stopped"))
    return "InvalidTransition"
  if (status === "completed" && !["invalidate", "correct"].includes(event.type))
    return "InvalidTransition"
  if ("taskId" in event) return applyTask(state, event)
  switch (event.type) {
    case "pause":
      return status === "paused" ? "InvalidTransition" : tasks
    case "resume":
      return status === "paused" ? tasks : "InvalidTransition"
    case "cancel":
      return tasks.map(stop)
  }
}

const statusAfter = (
  state: WorkflowState,
  event: WorkflowEvent,
  tasks: Tasks,
): WorkflowState["status"] => {
  if (event.type === "cancel" || state.status === "cancelling") {
    return tasks.some((task) => task.status === "stopping") ? "cancelling" : "cancelled"
  }
  if (event.type === "pause" || (state.status === "paused" && event.type !== "resume"))
    return "paused"
  if (tasks.every((task) => task.status === "succeeded")) return "completed"
  if (tasks.some((task) => ["running", "stopping", "input", "waiting"].includes(task.status)))
    return "running"
  return available(tasks).length === 0 ? "blocked" : "running"
}

/** Accept exactly one event against its expected revision, or leave the snapshot untouched. */
export const transitionWorkflow = (state: WorkflowState, event: WorkflowEvent): WorkflowResult => {
  const { revision, runId, events } = state
  const decoded = decodeEvent(event)
  if (Result.isFailure(decoded)) return reject(revision, "InvalidEvent")
  const next = structuredClone(decoded.success)
  if (next.runId !== runId) return reject(revision, "WrongRun")
  if (events.some((previous) => previous.id === next.id)) return reject(revision, "DuplicateEvent")
  if (next.revision !== revision) return reject(revision, "StaleRevision")
  const tasks = apply(state, next)
  if (typeof tasks === "string") return reject(revision, tasks)
  return Result.succeed({
    runId,
    revision: revision + 1,
    status: statusAfter(state, next, tasks),
    tasks,
    events: [...events, next],
  })
}

/** Stop at the first rejection. Its revision is the zero-based index of the invalid event. */
export const replayWorkflow = (
  definition: WorkflowDefinition,
  events: readonly WorkflowEvent[],
): WorkflowResult => {
  let result = createWorkflow(definition)
  for (const event of events) {
    if (Result.isFailure(result)) return result
    result = transitionWorkflow(result.success, event)
  }
  return result
}
