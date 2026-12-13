import { expect, test } from "bun:test"

import {
  createWorkflow,
  readyTasks,
  replayWorkflow,
  transitionWorkflow,
  type WorkflowEvent,
} from "@chatgpt-mod/sdk"
import { Result } from "effect"

type Action<E = WorkflowEvent> = E extends WorkflowEvent
  ? Omit<E, "runId" | "revision" | "id">
  : never

test("one PR survives corrections, revoked deployment access and a failed health check", () => {
  const definition = {
    runId: "delivery",
    tasks: [
      { id: "open" },
      { id: "candidate", dependsOn: ["open"], gates: ["checks", "approval"], maxCorrections: 2 },
      { id: "merge", dependsOn: ["candidate"], gates: ["permission", "release"] },
      { id: "deploy", dependsOn: ["merge"] },
      { id: "health", dependsOn: ["deploy"] },
    ],
  }
  let state = Result.getOrThrow(createWorkflow(definition))
  const task = (id: string) => {
    const found = state.tasks.find((item) => item.id === id)
    if (!found) throw new Error(id)
    return found
  }
  const send = (action: Action) => {
    const { runId, revision } = state
    const next = transitionWorkflow(state, { ...action, id: String(revision), runId, revision })
    if (Result.isFailure(next)) return next.failure.code
    state = next.success
    return "accepted"
  }
  const accept = (action: Action) => {
    expect(send(action)).toBe("accepted")
  }
  const execute = (
    taskId: string,
    operation: () => string | { status: number; commit: string },
  ) => {
    const assignment = { taskId, assignee: "simulator" }
    const status = send({ type: "start", ...assignment })
    if (status !== "accepted") return status
    const receipt = { ...assignment, attempt: task(taskId).attempt }
    const result = operation()
    return typeof result === "string"
      ? send({ ...receipt, type: "succeed", version: result, result })
      : send({ ...receipt, type: "fail", result })
  }
  const proof = (taskId: string, gate: string, version: string, evidence: string) => {
    const attempt = task(taskId).attempt
    return { type: "prove", taskId, attempt, version, gate, evidence, by: "operator" } as const
  }
  const ready = () => readyTasks(state).map(({ id }) => id)

  const pulls = new Map<string, string>()
  const merges: string[] = []
  const deployments: string[] = []
  const open = () =>
    execute("open", () => {
      const id = "pr-" + String(pulls.size + 1)
      pulls.set(id, "a")
      return id
    })
  expect(open()).toBe("accepted")
  const pr = String(task("open").version)
  const head = () => {
    const sha = pulls.get(pr)
    if (sha === undefined) throw new Error("Missing PR")
    return sha
  }
  const qualify = () => execute("candidate", head)
  const correct = (reason: string) => {
    accept({ type: "correct", taskId: "candidate", attempt: task("candidate").attempt, reason })
  }
  const merge = () => {
    if (task("candidate").version !== head()) correct("Head changed")
    return execute("merge", () => {
      merges.push(head())
      return "merged-" + head()
    })
  }
  expect(qualify()).toBe("accepted")
  correct("Reviewer requested changes")
  expect(ready()).toEqual(["candidate"])
  pulls.set(pr, "b")
  expect(open()).toBe("InvalidTransition")
  expect(qualify()).toBe("accepted")
  accept(proof("candidate", "checks", "b", "ci-b"))
  accept(proof("candidate", "approval", "b", "main-b"))

  expect(ready()).toEqual(["merge"])
  pulls.set(pr, "c")
  expect(merge()).toBe("InvalidTransition")
  expect(task("candidate").proofs).toEqual([])
  expect(qualify()).toBe("accepted")
  expect(send(proof("candidate", "approval", "b", "main-b"))).toBe("StaleVersion")
  accept(proof("candidate", "checks", "c", "ci-c"))
  expect(merge()).toBe("InvalidTransition")
  expect(merges).toEqual([])
  accept(proof("candidate", "approval", "c", "main-c"))
  expect(merge()).toBe("accepted")
  expect(merges).toEqual(["c"])
  expect([...pulls]).toEqual([["pr-1", "c"]])

  const commit = String(task("merge").version)
  const deploy = () =>
    execute("deploy", () => {
      deployments.push(commit)
      return commit
    })
  accept(proof("merge", "permission", commit, "grant-1"))
  accept(proof("merge", "release", commit, "staging"))
  expect(ready()).toEqual(["deploy"])
  const grant = task("merge").proofs.find(({ gate }) => gate === "permission")
  if (!grant) throw new Error("Missing permission")
  accept({ type: "invalidate", taskId: "merge", proofId: grant.id, reason: "Access revoked" })
  expect(deploy()).toBe("InvalidTransition")
  expect(deployments).toEqual([])
  accept({ type: "pause" })
  expect(send(proof("merge", "permission", commit, "grant-1"))).toBe("InvalidProof")
  accept(proof("merge", "permission", commit, "grant-2"))
  expect(deploy()).toBe("InvalidTransition")
  accept({ type: "resume" })
  expect(deploy()).toBe("accepted")
  expect(deployments).toEqual(["merged-c"])

  const probe = (status: number) => (status === 200 ? commit : { status, commit })
  expect(execute("health", () => probe(503))).toBe("accepted")
  expect(state.status).toBe("blocked")
  expect(task("health")).toMatchObject({
    status: "failed",
    result: { status: 503, commit: "merged-c" },
  })
  expect(deploy()).toBe("InvalidTransition")
  expect(deployments).toHaveLength(1)
  expect(Result.getOrThrow(replayWorkflow(definition, state.events))).toStrictEqual(state)
})
