import { Effect } from "effect"

import type { Context } from "./batch-work.ts"
import { type Run, treeKey } from "./journal.ts"

// Only guarded sessions own the entire lifecycle of the worker.
const release = (context: Context, run: Run, key: string) =>
  Effect.gen(function* () {
    const agentId = yield* context.trees.owner(key)
    if (agentId === undefined) return
    const event = run.flow.events.findLast(
      (e) =>
        (e.type === "succeed" || e.type === "fail" || e.type === "stopped") &&
        e.assignee === agentId &&
        treeKey(run, e.taskId) === key,
    )
    if (event?.type !== "succeed" && event?.type !== "fail" && event?.type !== "stopped") return
    const job = yield* context.jobs.reconcile(
      [run.flow.runId, event.taskId, event.attempt].join("/"),
    )
    if (
      job.agentId !== agentId ||
      !["completed", "failed", "interrupted"].includes(job.status) ||
      job.turnId === null
    )
      return
    yield* context.beforeSend(run)
    yield* context.trees.finish(job, key, context.evidence)
  })

export const handoff = (context: Context, run: Run) =>
  Effect.gen(function* () {
    if (context.guarded !== true) return
    const keys = new Set(run.flow.tasks.map((item) => treeKey(run, item.id)))
    for (const key of keys) yield* release(context, run, key)
  })
