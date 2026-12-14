import { type AgentJob, assignedTasks, type WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect, Equal } from "effect"

import { type Resources, savedRevision, steer, stop, sync } from "../agent/jobs.ts"
import { matchesAssignment, matchesJob, type Target } from "../agent/target.ts"
import { feedback, missingReport, outcome } from "../progress/reports.ts"
import { approve, canAutoApprove } from "./approval.ts"
import { clarify, interruptDiscussion, syncExchanges } from "./clarification.ts"
import type { Context, Decision } from "./context.ts"
import { explain, integrationFailure, type Problem, type Work } from "./store.ts"
import {
  type Action,
  active,
  correctionTarget,
  currentTask,
  overBudget,
  isMission,
  steeringTarget,
  requiresReadOnly,
  treeKey,
  jobId,
  type Run,
  development,
  reviewedRevision,
} from "./workflow.ts"

const invalid = "Preuve absente ou périmée. Vérifiez le tour de l’enfant."

const matchesProofs = (run: Run, task: WorkflowTask, job: AgentJob) =>
  (!requiresReadOnly(task) || job.readOnly === true) &&
  task.proofs.every((proof) =>
    proof.gate === "approval"
      ? (proof.by === "user" || (proof.by === "policy" && canAutoApprove(run, task))) &&
        proof.evidence === job.id
      : proof.by === job.agentId && proof.evidence === job.turnId,
  )

export const verify = (context: Context, run: Run) =>
  Effect.gen(function* () {
    const { jobs, scope, evidence } = context
    for (const task of run.flow.tasks) {
      if (task.status !== "succeeded" && task.status !== "waiting") continue
      const job = yield* jobs.reconcile(jobId(run, task))
      if (!matchesJob(task, run, job, scope) || job.agentId === scope.chatId)
        return yield* Effect.fail(invalid)
      const turn = yield* evidence.result(job).pipe(Effect.mapError(() => invalid))
      const saved = yield* savedRevision(context, run, task, job.agentId, turn)
      const [report] = outcome(run, task, job.agentId, turn, saved)
      if (
        report?.type !== "succeed" ||
        report.version !== task.version ||
        !Equal.equals(report.result, task.result) ||
        !matchesProofs(run, task, job)
      )
        return yield* Effect.fail(invalid)
    }
  })

const correction = (run: Run, task: WorkflowTask, reason: string): Action | undefined => {
  const target = correctionTarget(run, task)
  if (!target || overBudget(target) || overBudget(task)) return undefined
  return { type: "correct", taskId: target.id, attempt: target.attempt, reason }
}

const verifiedVerdict = (
  context: Context,
  run: Run,
  event: Extract<Action, { type: "succeed" | "fail" }>,
) =>
  Effect.gen(function* () {
    yield* verify(context, run)
    yield* context.beforeSend(run)
    const { head, base } = yield* context.trees.preflight(
      event.assignee,
      treeKey(run, event.taskId),
    )
    if (event.taskId === "dev") {
      if (event.type !== "succeed" || head === base || head !== event.version)
        return yield* Effect.fail(invalid)
      return
    }
    const analysis = event.taskId === "spec" || isMission(event.taskId)
    const expected = analysis ? (run.base ?? base) : development(run)?.version
    if (head !== base || head !== expected) return yield* Effect.fail(invalid)
  })

// Verify the prerequisites before the verdict can complete the run or invalidate its evidence.
export const checkedCommit =
  (context: Context): Resources["commit"] =>
  (run, ...actions) =>
    Effect.gen(function* () {
      const [event] = actions
      if (!(event?.type === "succeed" || (event?.type === "fail" && feedback(event))))
        return yield* context.commit(run, ...actions)
      const task = assignedTasks(run.flow).find((item) => item.id === event.taskId)
      if (!task) return yield* Effect.fail(invalid)
      const check = yield* Effect.result(verifiedVerdict(context, run, event))
      if (check._tag === "Failure") {
        if (check.failure !== invalid) return yield* Effect.fail(explain(check.failure))
        const { assignee, attempt, taskId } = event
        return yield* context.commit(run, {
          type: "fail",
          assignee,
          attempt,
          taskId,
          result: { error: invalid },
        })
      }
      if (event.type === "fail") {
        const next = correction(run, task, "Corriger le constat puis refaire les contrôles.")
        if (next) return yield* context.commit(run, event, next)
      }
      return yield* context.commit(run, ...actions)
    })

const resume = (context: Context, { run, problem }: Work) =>
  Effect.gen(function* () {
    if (run.flow.status !== "paused" && problem === "") {
      const task = currentTask(run)
      // A rejected development report starts a new attempt from the saved changes.
      if (task?.id === "dev" && task.status === "failed")
        return yield* correct(
          context,
          run,
          "Reprendre le développement et rendre un rapport conforme.",
        )
      if (!task || !missingReport(task)) return yield* Effect.fail("Ce ticket n’est pas en pause.")
      if (overBudget(task)) return yield* Effect.fail("Limite de corrections atteinte.")
      yield* verify(context, run)
      yield* context.commit(run, {
        type: "correct",
        taskId: task.id,
        attempt: task.attempt,
        reason: "Refaire le contrôle sur la même révision avec une preuve vérifiable.",
      })
      return
    }
    yield* verify(context, run)
    const resumed =
      run.flow.status === "paused" ? yield* context.commit(run, { type: "resume" }) : run
    const latest = yield* sync(context)(resumed)
    if (problem !== "" && latest === run) yield* context.mark(latest, "")
  })

const correctable = (run: Run, missionId?: string) => {
  if (missionId === undefined) {
    const task = currentTask(run)
    return task && !isMission(task.id) && ["waiting", "failed"].includes(task.status)
      ? task
      : undefined
  }
  const spec = run.flow.tasks.find((task) => task.id === "spec")
  if (!isMission(missionId) || !spec || !["pending", "waiting", "failed"].includes(spec.status))
    return
  if (overBudget(spec) || run.flow.status === "paused") return
  return run.flow.tasks.find(
    (task) => task.id === missionId && ["failed", "succeeded"].includes(task.status),
  )
}

const guide = (context: Context, run: Run, note: string, missionId?: string, target?: Target) =>
  Effect.gen(function* () {
    const task = steeringTarget(run, missionId)
    if (!task || task.assignee === null || !target || !matchesAssignment(target, run, task))
      return yield* Effect.fail("Choisissez la mission à guider.")
    yield* verify(context, run)
    yield* context.trees.check(task.assignee, treeKey(run, task.id))
    return yield* steer(context, run, note, task)
  })

const correct = (context: Context, run: Run, note: string, missionId?: string) =>
  Effect.gen(function* () {
    const task = correctable(run, missionId)
    if (!task || (missionId !== undefined && !note.trim()))
      return yield* Effect.fail("Aucune correction en attente.")
    const next = correction(run, task, note.trim() || "Reprendre la tentative précédente.")
    if (!next) return yield* Effect.fail("Limite de corrections atteinte.")
    yield* context.commit(run, next)
  })
// Recheck every proof first. The review verdict must still describe this revision.
const integrate = (context: Context, work: Work) =>
  Effect.gen(function* () {
    const revision = reviewedRevision(work.run)
    if (revision === undefined)
      return yield* Effect.fail("Seul un ticket terminé avec une révision revue peut être intégré.")
    yield* verify(context, work.run)
    const result = yield* context.trees
      .integrate(treeKey(work.run, "review"), revision)
      .pipe(Effect.mapError(integrationFailure(revision)))
    yield* context.note(work, { integrated: result })
  })

export const decide = (
  context: Context,
  work: Work,
  action: Decision,
  note: string,
  missionId?: string,
  target?: Target,
) =>
  Effect.gen(function* () {
    const { run } = work
    switch (action) {
      case "approve":
      case "reviewed":
        return yield* approve(context, run, action, verify)
      case "answer":
      case "discuss":
        yield* verify(context, run)
        return yield* clarify(context, run, action, note, target)
      case "pause":
        yield* context.commit(run, { type: "pause" })
        return
      case "stop":
        yield* interruptDiscussion(context, run)
        yield* stop(context)(run)
        return
      case "resume":
        return yield* resume(context, work)
      case "steer":
        return yield* guide(context, run, note, missionId, target)
      case "correct": {
        yield* correct(context, run, note, missionId)
        return
      }
      case "integrate":
        return yield* integrate(context, work)
    }
  })

const reconcileOne = (context: Context, work: Work) =>
  Effect.gen(function* () {
    const run = yield* syncExchanges(context, work.run)
    const latest =
      run.flow.status === "cancelling" ? yield* stop(context)(run) : yield* sync(context)(run)
    if (latest === run) yield* verify(context, latest)
    if (work.problem !== "") yield* context.mark(latest, "")
  })

export const isolated = <A, E extends Problem>(
  context: Context,
  id: string,
  operation: Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const result = yield* Effect.result(operation)
    if (result._tag === "Success") return
    const work = context.current().find((item) => item.id === id)
    if (!work) return yield* Effect.fail(explain(result.failure))
    yield* context.mark(work.run, explain(result.failure))
  })

export const reconcile = (context: Context) =>
  Effect.gen(function* () {
    for (const work of context.current()) {
      if (
        active(work.run) ||
        work.run.flow.status === "completed" ||
        work.run.flow.tasks.some((task) => task.status === "input" || task.status === "waiting")
      )
        yield* isolated(context, work.id, reconcileOne(context, work))
    }
  })
