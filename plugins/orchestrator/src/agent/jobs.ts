import {
  assignedTasks,
  type AgentJob,
  type AgentWorktrees,
  type AgentScope,
  agentResult,
  type openAgentJobs,
  type openAgentEvidence,
  type Sessions,
  type SessionTurn,
  type StorageError,
  type WorkflowError,
  type WorkflowTask,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import {
  type Action,
  eligible,
  jobId,
  requiresReadOnly,
  type Run,
  steeringTarget,
} from "../batch/workflow.ts"
import { outcome, prompt, requestedPaths } from "../progress/reports.ts"
import { matchesJob } from "./target.ts"

const unknown = "Tour non confirmé. Vérifiez l’enfant puis actualisez. Aucun renvoi automatique."

export type Resources = {
  readonly guarded?: boolean
  readonly trees?: AgentWorktrees
  readonly sessions: Sessions["Service"]
  readonly jobs: Effect.Success<ReturnType<typeof openAgentJobs>>
  readonly scope: AgentScope
  readonly evidence?: Effect.Success<ReturnType<typeof openAgentEvidence>>
  readonly commit: (
    run: Run,
    ...actions: readonly Action[]
  ) => Effect.Effect<Run, StorageError | WorkflowError | string>
  readonly beforeSend?: (run: Run) => Effect.Effect<void, string>
}

const liveJob = (
  job: AgentJob | undefined,
  task: WorkflowTask,
  run: Run,
  scope: AgentScope,
): job is AgentJob =>
  job !== undefined &&
  matchesJob(task, run, job, scope) &&
  job.agentId !== scope.chatId &&
  job.turnId !== null &&
  job.status === "inProgress"

export const steer = (resources: Resources, run: Run, text: string, task = steeringTarget(run)) =>
  Effect.gen(function* () {
    if (run.flow.status !== "running" || task?.status !== "running" || !text.trim())
      return yield* Effect.fail(unknown)
    const id = jobId(run, task)
    const job = yield* resources.jobs.reconcile(id)
    if (!liveJob(job, task, run, resources.scope)) return yield* Effect.fail(unknown)
    if (resources.beforeSend) yield* resources.beforeSend(run)
    const latest = yield* resources.jobs.read(id)
    if (!liveJob(latest, task, run, resources.scope) || latest.turnId !== job.turnId)
      return yield* Effect.fail(unknown)
    yield* resources.jobs.steer(id, text.trim())
  })

const resolveResult = (
  sessions: Sessions["Service"],
  evidence: Resources["evidence"],
  job: AgentJob,
  turn?: SessionTurn,
) => (evidence ? evidence.result(job, turn) : agentResult(sessions, job, turn))

const activeCommit = (task: WorkflowTask, run: Run) =>
  task.status === "running" && run.flow.status === "running"

export const savedRevision = (
  { guarded, trees, beforeSend }: Resources,
  run: Run,
  task: WorkflowTask,
  agentId: string,
  turn: SessionTurn,
) =>
  Effect.gen(function* () {
    if (guarded !== true || !trees || task.id !== "dev" || !beforeSend) return
    const paths = requestedPaths(turn)
    if (!paths) return
    const key = run.flow.runId
    const saved = yield* trees.commitReceipt(agentId, key, turn.id)
    const mismatch = "Les fichiers du worktree diffèrent de la demande de l’agent. Copie conservée."
    const exact = (actual: readonly string[]) =>
      paths.length === actual.length &&
      new Set(paths).size === paths.length &&
      paths.every((path) => actual.includes(path))
    if (saved) {
      if (!exact(saved.paths)) return yield* Effect.fail(mismatch)
      return saved.revision
    }
    // Replaying a verdict must never create a new commit.
    if (!activeCommit(task, run)) return yield* Effect.fail("Commit local non confirmé.")
    const preview = yield* trees.previewCommit(agentId, key, turn.id)
    if (!exact(preview.paths)) return yield* Effect.fail(mismatch)
    yield* beforeSend(run)
    const receipt = yield* trees.commit(agentId, key, turn.id, preview.fingerprint)
    if (receipt.base !== preview.base || !exact(receipt.paths)) return yield* Effect.fail(mismatch)
    return receipt.revision
  })

const awaitingCommit = (resources: Resources, run: Run, task: WorkflowTask, turn: SessionTurn) =>
  resources.guarded === true &&
  run.flow.status === "paused" &&
  task.id === "dev" &&
  requestedPaths(turn) !== undefined

const settle = (resources: Resources, run: Run, job: AgentJob, turn?: SessionTurn) =>
  Effect.gen(function* () {
    const { sessions, scope, commit, evidence } = resources
    const task = assignedTasks(run.flow).find((item) => matchesJob(item, run, job, scope))
    if (task === undefined || job.turnId === null) return yield* Effect.fail(unknown)
    if (["inProgress", "interrupting"].includes(job.status)) return run
    if (job.status === "dispatching") return yield* Effect.fail(unknown)
    const assignment = { taskId: task.id, attempt: task.attempt, assignee: job.agentId }
    if (task.status === "stopping") return yield* commit(run, { ...assignment, type: "stopped" })
    if (job.status !== "completed") {
      // The status lets the card explain the end of the turn. The provider's error stays raw.
      const result = { turnId: job.turnId, error: turn?.error ?? job.status, status: job.status }
      return yield* commit(run, { ...assignment, type: "fail", result })
    }
    const full = yield* resolveResult(sessions, evidence, job, turn)
    if (awaitingCommit(resources, run, task, full)) return run
    const saved = yield* savedRevision(resources, run, task, job.agentId, full)
    return yield* commit(run, ...outcome(run, task, job.agentId, full, saved))
  })

export const sync = (resources: Resources) => (run: Run, observed?: SessionTurn) =>
  Effect.gen(function* () {
    let current = run
    for (const task of assignedTasks(run.flow)) {
      const id = jobId(run, task)
      const { jobs } = resources
      if (observed !== undefined) {
        const claim = yield* jobs.read(id)
        if (claim?.turnId !== observed.id || claim.agentId !== task.assignee) continue
        const job = yield* jobs.observe(id, claim.agentId, observed)
        return yield* settle(resources, current, job, observed)
      }
      current = yield* settle(resources, current, yield* jobs.reconcile(id))
    }
    return current
  })

const dispatchOptions = (task: WorkflowTask, guarded?: boolean) => {
  if (requiresReadOnly(task) || (guarded === true && task.id !== "dev"))
    return { worktree: true, readOnly: true }
  return guarded === true ? { worktree: true } : undefined
}

export const assign = (resources: Resources, run: Run, task: WorkflowTask, agentId: string) =>
  Effect.gen(function* () {
    if (agentId === resources.scope.chatId || !eligible(run, task, agentId))
      return yield* Effect.fail("Cet enfant ne peut pas recevoir la tâche.")
    const started = yield* resources.commit(run, {
      type: "start",
      taskId: task.id,
      assignee: agentId,
    })
    const assigned = assignedTasks(started.flow).find((item) => item.id === task.id)
    if (assigned === undefined) return yield* Effect.fail(unknown)
    const id = jobId(started, assigned)
    if (resources.beforeSend) yield* resources.beforeSend(started)
    const result = yield* Effect.result(
      resources.jobs.dispatch(
        id,
        agentId,
        prompt(run, task, resources.guarded),
        dispatchOptions(task, resources.guarded),
      ),
    )
    if (result._tag === "Success") return yield* settle(resources, started, result.success)
    // Only the dispatching window can distinguish a refusal before the claim from an uncertain send.
    const failure = result.failure
    if (failure._tag === "AgentJobError" && failure.reason === "Unconfirmed") return yield* failure
    if ((yield* resources.jobs.read(id)) !== undefined) return yield* failure
    return yield* resources.commit(started, {
      type: "fail",
      taskId: assigned.id,
      attempt: assigned.attempt,
      assignee: agentId,
      result: {
        refused: true,
        error: "Envoi refusé avant réservation. Choisissez à nouveau un enfant.",
      },
    })
  })

const stopOne = (resources: Resources, run: Run, task: WorkflowTask) =>
  Effect.gen(function* () {
    const id = jobId(run, task)
    const claim = yield* resources.jobs.reconcile(id)
    if (!matchesJob(task, run, claim, resources.scope) || claim.agentId === resources.scope.chatId)
      return yield* Effect.fail(unknown)
    if (resources.beforeSend) yield* resources.beforeSend(run)
    const job = claim.status === "inProgress" ? yield* resources.jobs.interrupt(id) : claim
    return yield* settle(resources, run, job)
  })

export const stop = (resources: Resources) => (run: Run) =>
  Effect.gen(function* () {
    let current =
      run.flow.status === "cancelling" ? run : yield* resources.commit(run, { type: "cancel" })
    // An uncertain reply for one child must not prevent interruption of its siblings.
    let error: Effect.Error<ReturnType<typeof stopOne>> | undefined
    for (const task of assignedTasks(current.flow)) {
      const result = yield* Effect.result(stopOne(resources, current, task))
      if (result._tag === "Success") current = result.success
      else error ??= result.failure
    }
    if (error !== undefined) return yield* Effect.fail(error)
    return current
  })
