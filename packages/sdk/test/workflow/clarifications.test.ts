import { expect, test } from "bun:test"

import {
  assignedTasks,
  createWorkflow,
  nextWorkflowTask,
  replayWorkflow,
  transitionWorkflow,
  WorkflowEvent,
} from "@chatgpt-mod/sdk"
import { Result, Schema } from "effect"

import {
  assignment,
  cancel,
  correct,
  denied,
  event,
  failure,
  initial,
  proof,
  ready,
  reject,
  runId,
  start,
  step,
  stopped,
  success,
} from "./helpers.ts"

const ask = { ...assignment, type: "ask", result: { question: "Which date?" } } as const
const answer = { ...assignment, type: "answer", answer: " Tomorrow.\n" } as const

test("asking frees capacity without unblocking dependents, answering queues a fresh start", () => {
  const tasks = [
    { id: "a", maxCorrections: 0 },
    { id: "b", dependsOn: ["a"] },
  ]
  const active = step(initial(tasks), start("a"))
  expect(active.tasks[0]).not.toHaveProperty("clarifications")
  const result = { question: "Which date?" }
  const payload: unknown = result
  const input = step(active, { ...ask, result: payload })
  result.question = "changed"
  expect(input.status).toBe("running")
  expect(Result.getOrThrow(replayWorkflow({ runId, tasks }, input.events))).toStrictEqual(input)
  expect(input.tasks[0]).toMatchObject({
    status: "input",
    attempt: 1,
    assignee: "agent",
    result: ask.result,
  })
  expect(ready(input)).toEqual([])
  expect(assignedTasks(input)).toEqual([])
  const other = Result.getOrThrow(createWorkflow({ runId: "other", tasks: [{ id: "x" }] }))
  expect(nextWorkflowTask([input, other], 1)?.state).toBe(other)
  const pending = step(input, answer)
  expect(pending.tasks[0]).toMatchObject({
    status: "pending",
    attempt: 1,
    clarifications: 1,
    assignee: null,
    result: null,
  })
  expect(pending.events.at(-1)).toMatchObject(answer)
  expect(Result.getOrThrow(replayWorkflow({ runId, tasks }, pending.events))).toStrictEqual(pending)
  expect(ready(pending)).toEqual(["a"])
  const next = step(pending, start("a", "other"))
  expect(next.tasks[0]).toMatchObject({ attempt: 2, assignee: "other", clarifications: 1 })
  const done = step(next, { ...success, attempt: 2, assignee: "other" })
  expect(ready(done)).toEqual(["b"])
  denied(done, { ...correct, attempt: 2 }, "CorrectionLimit")
})

test("only the exact running assignment can ask and only its current question accepts an answer", () => {
  const active = step(initial([{ id: "a" }]), start("a"))
  denied(active, answer, "InvalidTransition")
  denied(active, { ...ask, result: undefined }, "InvalidEvent")
  denied(active, { ...ask, assignee: "other" }, "WrongAssignee")
  denied(active, { ...ask, attempt: 2 }, "StaleAttempt")
  const input = step(active, ask)
  for (const action of [ask, success, failure, correct, stopped, start("a")])
    denied(input, action, "InvalidTransition")
  for (const text of ["", " \t\n"]) denied(input, { ...answer, answer: text }, "InvalidEvent")
  denied(input, { ...answer, taskId: "other" }, "UnknownTask")
  denied(input, { ...answer, assignee: "other" }, "WrongAssignee")
  const pending = step(input, answer)
  denied(pending, answer, "WrongAssignee")
  reject(transitionWorkflow(pending, event(input, answer)), "DuplicateEvent")
  reject(transitionWorkflow(pending, { ...event(input, answer), id: "race" }), "StaleRevision")
  const again = step(pending, start("a"), { ...ask, attempt: 2 })
  denied(again, answer, "StaleAttempt")
})

test("repeated clarifications preserve the correction budget and replay from JSON", () => {
  const spec = { runId, tasks: [{ id: "a", maxCorrections: 1 }] }
  let state = initial(spec.tasks)
  for (let attempt = 1; attempt <= 4; attempt++) {
    state = step(state, start("a"), { ...ask, attempt }, { ...answer, attempt })
  }
  const retry = step(state, start("a"), { ...failure, attempt: 5 }, { ...correct, attempt: 5 })
  const done = step(
    retry,
    start("a"),
    { ...ask, attempt: 6 },
    { ...answer, attempt: 6 },
    start("a"),
    { ...failure, attempt: 7 },
  )
  expect(done.tasks[0]).toMatchObject({ attempt: 7, clarifications: 5 })
  denied(done, { ...correct, attempt: 7 }, "CorrectionLimit")
  const events = Schema.decodeUnknownSync(Schema.Array(WorkflowEvent))(
    JSON.parse(JSON.stringify(done.events)),
  )
  expect(Result.getOrThrow(replayWorkflow(spec, events))).toStrictEqual(done)
})

test("revoking a dependency clears outstanding questions without stopping or refunding work", () => {
  const tasks = [
    { id: "a", gates: ["x"] },
    { id: "b", dependsOn: ["a"], maxCorrections: 0 },
  ]
  const question = { ...ask, taskId: "b" }
  const reply = { ...answer, taskId: "b" }
  const active = step(
    initial(tasks),
    start("a"),
    success,
    proof,
    start("b"),
    question,
    reply,
    start("b"),
  )
  const input = step(active, { ...question, attempt: 2 })
  const revoked = step(input, {
    type: "invalidate",
    taskId: "a",
    proofId: "2",
    reason: "withdrawn",
  })
  expect(revoked.tasks[1]).toMatchObject({
    status: "exhausted",
    attempt: 2,
    clarifications: 1,
    result: null,
    assignee: null,
  })
  denied(revoked, { ...reply, attempt: 2 }, "WrongAssignee")
  expect(step(revoked, { ...proof, evidence: "new" }).status).toBe("blocked")
})

test("an invalidated question can restart within the remaining correction budget", () => {
  const tasks = [{ id: "a" }, { id: "b", dependsOn: ["a"] }]
  const question = { ...ask, taskId: "b" }
  const reply = { ...answer, taskId: "b" }
  const active = step(initial(tasks), start("a"), success, start("b"), question, reply, start("b"))
  const stopping = step(active, correct)
  denied(stopping, { ...question, attempt: 2 }, "InvalidTransition")
  const reset = step(active, { ...question, attempt: 2 }, correct)
  expect(reset.tasks[1]).toMatchObject({
    status: "pending",
    attempt: 2,
    clarifications: 1,
    assignee: null,
    result: null,
  })
  expect(ready(reset)).toEqual(["a"])
  const retried = step(reset, start("a"), { ...success, attempt: 2 }, start("b"))
  denied(retried, { ...reply, attempt: 2 }, "StaleAttempt")
  const done = step(retried, { ...success, taskId: "b", attempt: 3 })
  expect(done.status).toBe("completed")
  denied(done, { ...correct, taskId: "b", attempt: 3 }, "CorrectionLimit")
})

test("pause accepts questions and answers, cancellation only waits for active work", () => {
  const paused = step(initial(), start("a"), start("b"), { type: "pause" }, ask)
  expect(paused.status).toBe("paused")
  expect(assignedTasks(paused).map((task) => task.id)).toEqual(["b"])
  const pending = step(paused, answer)
  expect(pending.status).toBe("paused")
  expect(ready(pending)).toEqual([])
  denied(pending, start("a"), "InvalidTransition")
  expect(ready(step(pending, { type: "resume" }))).toEqual(["a"])
  const cancelling = step(paused, cancel)
  expect(cancelling.tasks.find((task) => task.id === "a")?.status).toBe("cancelled")
  denied(cancelling, answer, "InvalidTransition")
  expect(step(cancelling, { ...stopped, taskId: "b" }).status).toBe("cancelled")
  const cancelled = step(initial([{ id: "a" }]), start("a"), ask, cancel)
  expect(cancelled.status).toBe("cancelled")
  denied(cancelled, answer, "InvalidTransition")
})
