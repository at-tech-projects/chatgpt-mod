import { expect, test } from "bun:test"

import {
  assignedTasks,
  createWorkflow,
  nextWorkflowTask,
  readyTasks,
  replayWorkflow,
  transitionWorkflow,
  type WorkflowDefinition,
  WorkflowError,
  WorkflowEvent,
  type WorkflowResult,
  type WorkflowState,
} from "@chatgpt-mod/sdk"
import { Effect, Result, Schema } from "effect"

type Body<T> = T extends WorkflowEvent ? Omit<T, "id" | "runId" | "revision"> : never
type Action = Body<WorkflowEvent>

const runId = "run-1"
const definition: WorkflowDefinition = {
  runId,
  tasks: [{ id: "c", dependsOn: ["a", "b"] }, { id: "a", gates: ["x", "y"] }, { id: "b" }],
}

const initial = (tasks: WorkflowDefinition["tasks"] = definition.tasks) =>
  Result.getOrThrow(createWorkflow({ runId, tasks }))

const event = ({ revision }: WorkflowState, action: Action): WorkflowEvent => ({
  id: String(revision),
  runId,
  revision,
  ...action,
})
const step = (state: WorkflowState, ...actions: readonly Action[]) =>
  actions.reduce(
    (current, action) => Result.getOrThrow(transitionWorkflow(current, event(current, action))),
    state,
  )

const reject = (result: WorkflowResult, code: WorkflowError["code"]) => {
  const error = Result.getOrThrow(Result.flip(result))
  expect(error).toBeInstanceOf(WorkflowError)
  expect(error.code).toBe(code)
  return error
}
const denied = (state: WorkflowState, action: Action, code: WorkflowError["code"]) => {
  const error = reject(transitionWorkflow(state, event(state, action)), code)
  expect(error.revision).toBe(state.revision)
}
const ready = (state: WorkflowState) => readyTasks(state).map((task) => task.id)
const start = (taskId: string, assignee = "agent") => ({ type: "start", taskId, assignee }) as const
const assignment = { taskId: "a", attempt: 1, assignee: "agent" }
const success = { ...assignment, type: "succeed", version: "v1", result: { count: 2 } } as const
const failure = { ...assignment, type: "fail", result: { error: "missing input" } } as const
const proof = {
  type: "prove",
  taskId: "a",
  attempt: 1,
  version: "v1",
  gate: "x",
  by: "owner",
  evidence: "ref-1",
} as const
const correct = { type: "correct", taskId: "a", attempt: 1, reason: "changed input" } as const
const cancel = { type: "cancel" } as const
const stopped = { ...assignment, type: "stopped" } as const

test("rejects ambiguous or unreachable graphs and invalid budgets", () => {
  const invalid: WorkflowDefinition["tasks"][] = [
    [],
    [{ id: " " }],
    [{ id: "a" }, { id: "a" }],
    [{ id: "a", dependsOn: ["b"] }],
    [{ id: "a", dependsOn: ["a"] }],
    [{ id: "a", dependsOn: ["b"] }, { id: "b", dependsOn: ["a"] }, { id: "independent" }],
    [{ id: "a" }, { id: "b", dependsOn: ["a", "a"] }],
    [{ id: "a", gates: ["x", "x"] }],
    [{ id: "a", maxCorrections: -1 }],
    [{ id: "a", maxCorrections: 1.5 }],
  ]
  for (const tasks of invalid) reject(createWorkflow({ runId, tasks }), "InvalidDefinition")
  reject(createWorkflow({ runId: "", tasks: [{ id: "a" }] }), "InvalidDefinition")
})

test("all dependencies and distinct gates for the exact result must pass", () => {
  const state = initial()
  expect(ready(state)).toEqual(["a", "b"])
  denied(state, start("c"), "InvalidTransition")
  denied(state, start("missing"), "UnknownTask")
  const running = step(state, start("a"), start("b"))
  denied(running, start("a", "other"), "InvalidTransition")
  denied(running, { ...success, assignee: "other" }, "WrongAssignee")
  denied(running, { ...failure, attempt: 2 }, "StaleAttempt")
  denied(running, stopped, "InvalidTransition")
  const waiting = step(running, success)
  expect(waiting.tasks[1]).toMatchObject({
    status: "waiting",
    result: { count: 2 },
    assignee: "agent",
  })
  denied(waiting, success, "InvalidTransition")
  denied(waiting, { ...proof, evidence: " " }, "InvalidEvent")
  denied(waiting, { ...proof, gate: "unknown" }, "InvalidProof")
  denied(waiting, { ...proof, version: "v0" }, "StaleVersion")
  const partial = step(waiting, proof)
  denied(partial, { ...proof, evidence: "other" }, "InvalidProof")
  const verified = step(partial, { ...proof, gate: "y", evidence: "ref-2" })
  expect(ready(verified)).toEqual([])
  const joined = step(verified, { ...success, taskId: "b" })
  expect(ready(joined)).toEqual(["c"])
  const done = step(joined, start("c"), { ...success, taskId: "c" })
  expect(done.status).toBe("completed")
  expect(ready(done)).toEqual([])
  denied(done, cancel, "InvalidTransition")
  expect(ready(state)).toEqual(["a", "b"])
})

test("failure blocks dependents and correction requires a new attributed attempt within budget", () => {
  const blocked = step(initial([{ id: "a" }, { id: "b", dependsOn: ["a"] }]), start("a"), failure)
  expect(blocked.status).toBe("blocked")
  expect(ready(blocked)).toEqual([])
  denied(blocked, start("a"), "InvalidTransition")
  denied(blocked, start("b"), "InvalidTransition")
  const retry = step(blocked, correct, start("a", "replacement"))
  expect(retry.tasks[0]).toMatchObject({ attempt: 2, assignee: "replacement", result: null })
  denied(retry, success, "StaleAttempt")
  denied(retry, { ...success, attempt: 2 }, "WrongAssignee")
  const failed = step(retry, { ...failure, attempt: 2, assignee: "replacement" })
  denied(failed, { ...correct, attempt: 2 }, "CorrectionLimit")
  expect(failed.events[1]).toMatchObject(failure)
  const fixed = step(initial([{ id: "a", maxCorrections: 0 }]), start("a"), failure)
  denied(fixed, correct, "CorrectionLimit")
})

test("correcting an ancestor clears its entire branch but keeps history and unrelated work", () => {
  const state = initial([
    { id: "c", dependsOn: ["b"] },
    { id: "b", dependsOn: ["a"], gates: ["x"] },
    { id: "a", gates: ["x"] },
    { id: "other" },
  ])
  const done = step(
    state,
    start("other"),
    { ...success, taskId: "other" },
    start("a"),
    success,
    proof,
    start("b"),
    { ...success, taskId: "b" },
    { ...proof, taskId: "b" },
    start("c"),
    { ...failure, taskId: "c" },
  )
  const reset = step(done, correct)
  expect(ready(reset)).toEqual(["a"])
  expect(reset.tasks[3]).toEqual(done.tasks[3])
  for (const task of reset.tasks.slice(0, 3)) {
    expect(task).toMatchObject({
      status: "pending",
      attempt: 1,
      version: null,
      proofs: [],
      result: null,
    })
  }
  expect(done.tasks[1]?.proofs).toHaveLength(1)
  const next = step(reset, start("a"), { ...success, attempt: 2, version: "v2" })
  denied(next, proof, "StaleAttempt")
  denied(next, { ...proof, attempt: 2 }, "StaleVersion")
  const checked = step(next, { ...proof, attempt: 2, version: "v2", evidence: "ref-2" })
  expect(ready(checked)).toEqual(["b"])
  const active = step(checked, start("b"))
  denied(active, { ...success, taskId: "b" }, "StaleAttempt")
  expect(active.tasks[1]?.attempt).toBe(2)
})

test("revoking a proof fences active descendants until their stops are confirmed", () => {
  const state = initial([
    { id: "a", gates: ["x", "y"] },
    { id: "b", dependsOn: ["a"] },
  ])
  const other = { ...proof, gate: "y", evidence: "ref-2" }
  const active = step(state, start("a"), success, proof, other, start("b"))
  const revoke = { type: "invalidate", taskId: "a", proofId: "2", reason: "withdrawn" } as const
  const revoked = step(active, revoke)
  expect(revoked.tasks[0]).toMatchObject({ status: "waiting", proofs: [other] })
  expect(revoked.tasks[1]?.status).toBe("stopping")
  denied(revoked, revoke, "InvalidProof")
  denied(revoked, proof, "InvalidProof")
  denied(revoked, { ...success, taskId: "b" }, "InvalidTransition")
  const verified = step(revoked, { ...proof, evidence: "ref-3" })
  denied(verified, revoke, "InvalidProof")
  expect(ready(verified)).toEqual([])
  const pending = step(verified, { ...stopped, taskId: "b" })
  expect(ready(pending)).toEqual(["b"])
  const done = step(pending, start("b"), { ...success, taskId: "b", attempt: 2 })
  expect(done.status).toBe("completed")
  const withdrawn = step(done, { ...revoke, proofId: "3" })
  expect(withdrawn.status).toBe("running")
  expect(withdrawn.tasks[1]).toMatchObject({ status: "exhausted", result: null })
  const exhausted = step(withdrawn, { ...other, evidence: "ref-4" })
  expect(exhausted.status).toBe("blocked")
  expect(ready(exhausted)).toEqual([])
  denied(exhausted, start("b"), "InvalidTransition")
})

test("upstream changes cannot renew a consumed budget, even with an outstanding stop", () => {
  const tasks = [{ id: "a" }, { id: "b", dependsOn: ["a"], maxCorrections: 0 }]
  const changing = step(initial(tasks), start("a"), success, start("b"), correct)
  const ack = { ...stopped, taskId: "b" }
  const exhausted = step(changing, ack, start("a"), { ...success, attempt: 2 })
  expect(exhausted.tasks[1]?.status).toBe("exhausted")
  expect(exhausted.status).toBe("blocked")
  expect(step(changing, cancel, ack).status).toBe("cancelled")
  expect(Result.getOrThrow(replayWorkflow({ runId, tasks }, exhausted.events))).toStrictEqual(
    exhausted,
  )
})

test("an explicit budget allows exactly that many corrections beyond the initial attempt", () => {
  const state = initial([{ id: "a", maxCorrections: 2 }])
  const retry = step(state, start("a"), failure, correct, start("a"), { ...failure, attempt: 2 })
  const final = step(retry, { ...correct, attempt: 2 }, start("a"), { ...failure, attempt: 3 })
  expect(final.tasks[0]?.attempt).toBe(3)
  denied(final, { ...correct, attempt: 3 }, "CorrectionLimit")
})

test("pause accepts in-flight outcomes and resume unlocks only eligible tasks", () => {
  const pause = { type: "pause" } as const
  const resume = { type: "resume" } as const
  const state = initial([{ id: "a" }, { id: "b" }])
  denied(state, resume, "InvalidTransition")
  const paused = step(state, start("a"), pause)
  denied(paused, pause, "InvalidTransition")
  denied(paused, start("b"), "InvalidTransition")
  const received = step(paused, success)
  expect(received.status).toBe("paused")
  expect(received.tasks[0]?.result).toEqual(success.result)
  expect(ready(received)).toEqual([])
  expect(ready(step(received, resume))).toEqual(["b"])
  expect(step(paused, failure, resume).tasks[0]?.status).toBe("failed")
  expect(step(initial([{ id: "a" }]), start("a"), pause, success, resume).status).toBe("completed")
})

test("cancel waits for every active assignee, including when paused", () => {
  expect(step(initial(), cancel).status).toBe("cancelled")
  const stopping = step(initial(), start("a"), start("b"), { type: "pause" }, cancel)
  expect(stopping.status).toBe("cancelling")
  expect(stopping.tasks[0]?.status).toBe("cancelled")
  denied(stopping, success, "InvalidTransition")
  denied(stopping, { type: "resume" }, "InvalidTransition")
  denied(stopping, { ...stopped, assignee: "wrong" }, "WrongAssignee")
  denied(stopping, { ...stopped, attempt: 2 }, "StaleAttempt")
  const last = step(stopping, stopped)
  expect(last.status).toBe("cancelling")
  denied(last, stopped, "InvalidTransition")
  const cancelled = step(last, { ...stopped, taskId: "b" })
  expect(cancelled.status).toBe("cancelled")
  expect(ready(cancelled)).toEqual([])
  denied(cancelled, start("c"), "InvalidTransition")
  denied(cancelled, cancel, "InvalidTransition")
})

test("invalid, cross-run, stale and duplicate events never append or advance", () => {
  const state = initial()
  const first = event(state, start("a"))
  const running = step(state, start("a"))
  const snapshot = JSON.stringify(running)
  reject(transitionWorkflow(running, first), "DuplicateEvent")
  reject(transitionWorkflow(running, { ...first, revision: 1 }), "DuplicateEvent")
  const next = event(running, success)
  reject(transitionWorkflow(running, { ...next, runId: "other" }), "WrongRun")
  reject(transitionWorkflow(running, { ...next, revision: 0 }), "StaleRevision")
  reject(transitionWorkflow(running, { ...next, revision: 2 }), "StaleRevision")
  reject(transitionWorkflow(running, { ...next, id: "" }), "InvalidEvent")
  denied(running, { ...success, result: Number.NaN }, "InvalidEvent")
  const unknown = { ...next, extra: true }
  reject(transitionWorkflow(running, unknown), "InvalidEvent")
  expect(JSON.stringify(running)).toBe(snapshot)
})

test("JSON replay is deterministic in plain code and Effect, and stops at the first rejection", () => {
  const gates = ["x"]
  const spec = { runId, tasks: [{ id: "a", gates }] }
  const result = { values: [1, 2] }
  const done = step(initial(spec.tasks), start("a"), { ...success, result }, proof)
  const events = Schema.decodeUnknownSync(Schema.Array(WorkflowEvent))(
    JSON.parse(JSON.stringify(done.events)),
  )
  const replayed = Effect.runSync(Effect.fromResult(replayWorkflow(spec, events)))
  expect(replayed).toStrictEqual(done)
  expect(JSON.stringify(replayed)).toBe(JSON.stringify(done))
  const error = reject(
    replayWorkflow(spec, [...events, event(initial(), start("a"))]),
    "DuplicateEvent",
  )
  expect(error.revision).toBe(3)
  result.values.push(3)
  gates.push("y")
  expect(done.tasks[0]?.result).toEqual({ values: [1, 2] })
  expect(done.tasks[0]?.gates).toEqual(["x"])
  expect(done.events[1]).toMatchObject({ result: { values: [1, 2] } })
})

test("capacity includes paused and stopping agents even when their workflow is ineligible", () => {
  const other = Result.getOrThrow(createWorkflow({ runId: "other", tasks: [{ id: "x" }] }))
  const paused = step(initial(), start("a"), { type: "pause" })
  const stopping = step(paused, { type: "cancel" })
  for (const busy of [paused, stopping]) {
    expect(assignedTasks(busy).map((task) => task.id)).toEqual(["a"])
    expect(nextWorkflowTask([other, busy], 1, (state) => state === other)).toBeUndefined()
    expect(nextWorkflowTask([other, busy], 2)?.task.id).toBe("x")
  }
  expect(nextWorkflowTask([step(stopping, stopped), other], 1)?.state).toBe(other)
  for (const invalid of [0, -1, 1.5, Infinity, NaN])
    expect(nextWorkflowTask([other], invalid)).toBeUndefined()
})

test("dispatch favors idle workflows, then fewer starts, then declaration order", () => {
  const other = Result.getOrThrow(createWorkflow({ runId: "other", tasks: [{ id: "x" }] }))
  const fresh = initial()
  expect(nextWorkflowTask([fresh, other], 2)?.task.id).toBe("a")
  expect(nextWorkflowTask([fresh, other], 2, (_, task) => task.id === "b")?.task.id).toBe("b")
  expect(nextWorkflowTask([step(fresh, start("a")), other], 2)?.state).toBe(other)
  expect(nextWorkflowTask([step(fresh, start("a"), success), other], 2)?.state).toBe(other)
})
