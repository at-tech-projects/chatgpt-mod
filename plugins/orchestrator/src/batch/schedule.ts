import { assignedTasks, nextWorkflowTask, type WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { assign } from "../agent/jobs.ts"
import { progress } from "../progress/ticket.ts"
import { isolated, verify, type Context } from "./decisions.ts"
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

const handoff = (context: Context, run: Run) =>
  Effect.gen(function* () {
    if (context.guarded !== true) return
    const keys = new Set(run.flow.tasks.map((item) => treeKey(run, item.id)))
    for (const key of keys) yield* release(context, run, key)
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
        if (context.assertTickets) yield* context.assertTickets([work])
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
    // A user discussion occupies the same root turn needed for provisioning. Keep the
    // approved task ready until the root completes, without reserving a spawn receipt.
    if (context.guarded === true) {
      const parent = yield* context.sessions.read(context.scope.chatId)
      if (parent.status.type === "active") return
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
