import { assignedTasks, nextWorkflowTask, type WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { assign } from "../agent/jobs.ts"
import { progress } from "../progress/ticket.ts"
import { isolated, verify, type Context } from "./decisions.ts"
import { handoff } from "./handoff.ts"
import type { Work } from "./store.ts"
import { isMission, jobId, treeKey, type Run } from "./workflow.ts"

// A 24 KiB result can appear in both the workflow and the evidence log. This is headroom, not a reservation.
const checkSpace = ({ usage, all }: Context) =>
  Effect.gen(function* () {
    if (!usage) return
    const capacity = yield* Effect.result(usage)
    if (capacity._tag === "Failure") {
      if (capacity.failure.code === "Unsupported") return
      return yield* capacity.failure
    }
    const { usedBytes, quotaBytes } = capacity.success
    const assigned = all().reduce((sum, { run }) => sum + assignedTasks(run.flow).length, 0)
    const minimum = (assigned + 1) * 64 * 1024 + 32 * 1024
    if (quotaBytes - usedBytes < minimum)
      return yield* Effect.fail(
        "Espace du journal insuffisant pour les prochaines preuves. Aucun nouvel agent lancé pour cette étape. Les travaux en cours restent suivis.",
      )
  })

const launch = (context: Context, work: Work, task: WorkflowTask, retryRefused: boolean) =>
  Effect.gen(function* () {
    const { run } = work
    yield* verify(context, run)
    const key = treeKey(run, task.id)
    const owner = yield* context.trees.owner(key)
    if (
      owner !== undefined &&
      run.flow.events.some((event) => event.type === "start" && event.assignee === owner)
    )
      return
    yield* checkSpace(context)
    if (context.assertTickets) yield* context.assertTickets([work])
    yield* context.beforeSend(run)
    const agent = yield* context.jobs.spawnAgent(jobId(run, task, task.attempt + 1), {
      retryRefused,
    })
    const reused = context
      .all()
      .some((item) =>
        item.run.flow.events.some((event) => event.type === "start" && event.assignee === agent.id),
      )
    if (reused) return yield* Effect.fail("Cet enfant a déjà reçu une autre tentative.")
    // Native provisioning can take a full turn. Recheck before allocating or sending any work.
    if (context.assertTickets) yield* context.assertTickets([work])
    yield* context.beforeSend(run)
    const tree = yield* context.trees.acquire(agent.id, key)
    const checkBase =
      run.specialists !== undefined &&
      (isMission(task.id) || task.id === "spec" || (task.id === "dev" && task.attempt === 0))
    const pinned = checkBase ? yield* context.pin(run, tree.head) : run
    const beforeSend = (started: Run) =>
      Effect.gen(function* () {
        // The worker can finish before dispatch returns. Publish its identity first.
        context.onAssigned?.(context.current().map(progress))
        yield* context.beforeSend(started)
        const latest = yield* context.trees.check(agent.id, key)
        if (checkBase && latest.head !== pinned.base)
          return yield* Effect.fail("Révision de départ différente de celle du cadrage.")
      })
    yield* assign({ ...context, beforeSend }, pinned, task, agent.id)
  })

export const schedule = (context: Context, concurrency: number, retryTicket?: string) =>
  Effect.gen(function* () {
    for (const { id, run, problem } of context.current()) {
      if (!problem) yield* isolated(context, id, handoff(context, run))
    }
    const tried = new Set<string>()
    const candidates = context.current().flatMap(({ run }) => run.flow.tasks)
    while (tried.size < candidates.length) {
      const byFlow = new Map(
        context
          .current()
          .filter((work) => !work.problem)
          .map((work) => [work.run.flow, work]),
      )
      const next = nextWorkflowTask(
        context.all().map((work) => work.run.flow),
        concurrency,
        (flow, task) => byFlow.has(flow) && !tried.has(flow.runId + "/" + task.id),
      )
      if (!next) return
      const work = byFlow.get(next.state)
      if (!work) return
      tried.add(next.state.runId + "/" + next.task.id)
      yield* isolated(context, work.id, launch(context, work, next.task, work.id === retryTicket))
    }
  })
