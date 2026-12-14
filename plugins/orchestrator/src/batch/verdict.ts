import { type AgentJob, assignedTasks, type WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect, Equal } from "effect"

import { type Resources, savedRevision } from "../agent/jobs.ts"
import { matchesJob } from "../agent/target.ts"
import { feedback, outcome } from "../progress/reports.ts"
import { canAutoApprove } from "./approval.ts"
import type { Context } from "./context.ts"
import { noteRemoved } from "./restore.ts"
import { explain, type Problem } from "./store.ts"
import {
  type Action,
  correctionTarget,
  development,
  isMission,
  jobId,
  overBudget,
  requiresReadOnly,
  type Run,
  treeKey,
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

export const correction = (run: Run, task: WorkflowTask, reason: string): Action | undefined => {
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
    const { head, base, origin } = yield* context.trees.preflight(
      event.assignee,
      treeKey(run, event.taskId),
    )
    // A restored or recorded head counts as work of this attempt. Compare with the head before.
    if (event.taskId === "dev") {
      if (event.type !== "succeed" || head === origin || head !== event.version)
        return yield* Effect.fail(invalid)
      return
    }
    const analysis = event.taskId === "spec" || isMission(event.taskId)
    const expected = analysis ? (run.base ?? base) : development(run)?.version
    if (head !== base || head !== expected) return yield* Effect.fail(invalid)
  })

// A missing restored file is shown with the proof. The check never blocks the verdict.
const afterVerdict = (context: Context, latest: Run, event: Action) =>
  event.type === "succeed" && event.taskId === "dev"
    ? noteRemoved(context, latest, event.attempt).pipe(Effect.orElseSucceed(() => latest))
    : Effect.succeed(latest)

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
      return yield* afterVerdict(context, yield* context.commit(run, ...actions), event)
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
