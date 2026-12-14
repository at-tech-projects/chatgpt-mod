import type { WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { isCompleteSpecification } from "../progress/specification.ts"
import type { Context } from "./context.ts"
import type { verify as verifyEvidence } from "./decisions.ts"
import { jobId, currentTask, type Run } from "./workflow.ts"

// Replay the same policy for a past proof, even after subsequent development corrections.
export const canAutoApprove = (run: Run, task: WorkflowTask) => {
  if (
    run.approval !== "automatic" ||
    run.structured !== true ||
    task.id !== "spec" ||
    task.attempt !== 1
  )
    return false
  if (!isCompleteSpecification(task.result, true)) return false
  for (const event of run.flow.events) {
    if (event.type === "succeed" && event.taskId === "spec") return event.attempt === task.attempt
    if (["ask", "fail", "correct", "invalidate"].includes(event.type)) return false
  }
  return false
}

const requiresReview = (run: Run) => (run.approval ?? "manual") !== "manual"
export const approve = (
  context: Context,
  run: Run,
  method: "approve" | "reviewed" | "policy",
  verify: typeof verifyEvidence,
) =>
  Effect.gen(function* () {
    const task = currentTask(run)
    if (
      run.flow.status !== "running" ||
      task?.id !== "spec" ||
      task.status !== "waiting" ||
      task.version === null
    )
      return yield* Effect.fail("Aucune spécification à approuver.")
    if (!isCompleteSpecification(task.result, run.structured))
      return yield* Effect.fail("Spécification incomplète. Demandez une correction.")
    if (method === "approve" && requiresReview(run))
      return yield* Effect.fail("Relisez cette version avant de la valider.")
    if (method === "policy" && !canAutoApprove(run, task))
      return yield* Effect.fail("Approbation automatique impossible.")
    yield* verify(context, run)
    yield* context.beforeSend(run)
    yield* context.commit(run, {
      type: "prove",
      taskId: task.id,
      attempt: task.attempt,
      version: task.version,
      gate: "approval",
      by: method === "policy" ? "policy" : "user",
      evidence: jobId(run, task),
    })
  })
