import { expect } from "bun:test"

import {
  createWorkflow,
  readyTasks,
  transitionWorkflow,
  type WorkflowDefinition,
  WorkflowError,
  type WorkflowEvent,
  type WorkflowResult,
  type WorkflowState,
} from "@chatgpt-mod/sdk"
import { Result } from "effect"

type Body<T> = T extends WorkflowEvent ? Omit<T, "id" | "runId" | "revision"> : never
type Action = Body<WorkflowEvent>

export const runId = "run-1"
const definition: WorkflowDefinition = {
  runId,
  tasks: [{ id: "c", dependsOn: ["a", "b"] }, { id: "a", gates: ["x", "y"] }, { id: "b" }],
}

export const initial = (tasks: WorkflowDefinition["tasks"] = definition.tasks) =>
  Result.getOrThrow(createWorkflow({ runId, tasks }))

export const event = ({ revision }: WorkflowState, action: Action): WorkflowEvent => ({
  id: String(revision),
  runId,
  revision,
  ...action,
})
export const step = (state: WorkflowState, ...actions: readonly Action[]) =>
  actions.reduce(
    (current, action) => Result.getOrThrow(transitionWorkflow(current, event(current, action))),
    state,
  )

export const reject = (result: WorkflowResult, code: WorkflowError["code"]) => {
  const error = Result.getOrThrow(Result.flip(result))
  expect(error).toBeInstanceOf(WorkflowError)
  expect(error.code).toBe(code)
  return error
}
export const denied = (state: WorkflowState, action: Action, code: WorkflowError["code"]) => {
  const error = reject(transitionWorkflow(state, event(state, action)), code)
  expect(error.revision).toBe(state.revision)
}
export const ready = (state: WorkflowState) => readyTasks(state).map((task) => task.id)
export const start = (taskId: string, assignee = "agent") =>
  ({ type: "start", taskId, assignee }) as const
export const assignment = { taskId: "a", attempt: 1, assignee: "agent" }
export const success = {
  ...assignment,
  type: "succeed",
  version: "v1",
  result: { count: 2 },
} as const
export const failure = { ...assignment, type: "fail", result: { error: "missing input" } } as const
export const proof = {
  type: "prove",
  taskId: "a",
  attempt: 1,
  version: "v1",
  gate: "x",
  by: "owner",
  evidence: "ref-1",
} as const
export const correct = {
  type: "correct",
  taskId: "a",
  attempt: 1,
  reason: "changed input",
} as const
export const cancel = { type: "cancel" } as const
export const stopped = { ...assignment, type: "stopped" } as const
