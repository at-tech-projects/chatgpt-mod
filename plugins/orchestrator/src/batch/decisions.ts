import { Effect } from "effect"

import { steer, stop, sync } from "../agent/jobs.ts"
import { matchesAssignment, type Target } from "../agent/target.ts"
import { missingReport } from "../progress/reports.ts"
import { approve } from "./approval.ts"
import { clarify, interruptDiscussion, syncExchanges } from "./clarification.ts"
import type { Context, Decision, Work } from "./context.ts"
import { branchDecision, isBranchDecision, requireChoice } from "./saved-actions.ts"
import { correction, isolated, verify } from "./verdict.ts"
import {
  active,
  currentTask,
  overBudget,
  isMission,
  steeringTarget,
  treeKey,
  type Run,
} from "./workflow.ts"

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
    yield* requireChoice(run)
    const task = correctable(run, missionId)
    if (!task || (missionId !== undefined && !note.trim()))
      return yield* Effect.fail("Aucune correction en attente.")
    const next = correction(run, task, note.trim() || "Reprendre la tentative précédente.")
    if (!next) return yield* Effect.fail("Limite de corrections atteinte.")
    yield* context.commit(run, next)
  })
// Recheck every proof first. The review verdict must still describe this revision.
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
    if (isBranchDecision(action))
      return yield* branchDecision(context, work, action, note, (latest) =>
        note.trim() === "" ? resume(context, latest) : correct(context, latest.run, note),
      )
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
      case "correct":
        yield* correct(context, run, note, missionId)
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
