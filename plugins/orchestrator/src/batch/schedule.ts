import { assignedTasks, nextWorkflowTask, type WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { assign } from "../agent/jobs.ts"
import { progress } from "../progress/ticket.ts"
import { approve, canAutoApprove } from "./approval.ts"
import type { Context, Work } from "./context.ts"
import { acquireFor, causeOf, planRestore } from "./restore.ts"
import { keepChanges, keepForAnswer } from "./shelve.ts"
import { isolated, verify } from "./verdict.ts"
import { isMission, jobId, treeKey, type Run } from "./workflow.ts"

export { checkedCommit } from "./verdict.ts"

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

const terminalJob = (run: Run, agentId: string, key: string) => {
  const event = run.flow.events.findLast(
    (e) =>
      (e.type === "succeed" || e.type === "fail" || e.type === "stopped" || e.type === "ask") &&
      e.assignee === agentId &&
      treeKey(run, e.taskId) === key,
  )
  if (!event || !("attempt" in event)) return
  const id = [run.flow.runId, event.taskId, event.attempt].join("/")
  const last = event.type === "ask" ? run.exchanges?.findLast((e) => e.jobId === id) : undefined
  if (event.type === "ask" && run.flow.status !== "cancelled" && run.flow.status !== "cancelling")
    return
  return { id: last?.id ?? id, taskId: event.taskId, attempt: event.attempt, cause: causeOf(event) }
}

// Only guarded sessions own the entire lifecycle of the worker. Uncommitted changes are saved
// on a dedicated ref first, so that a failed attempt never blocks the next one.
const release = (context: Context, run: Run, key: string) =>
  Effect.gen(function* () {
    const agentId = yield* context.trees.owner(key)
    if (agentId === undefined) return run
    const terminal = terminalJob(run, agentId, key)
    if (terminal === undefined) return run
    const job = yield* context.jobs.reconcile(terminal.id)
    if (
      job.agentId !== agentId ||
      !["completed", "failed", "interrupted"].includes(job.status) ||
      job.turnId === null
    )
      return run
    yield* context.beforeSend(run)
    const latest = yield* keepChanges(context, run, agentId, key, terminal)
    yield* context.trees.finish(job, key, context.evidence)
    return latest
  })

const handoff = (context: Context, run: Run) =>
  Effect.gen(function* () {
    if (context.guarded !== true) return run
    const keys = new Set(run.flow.tasks.map((item) => treeKey(run, item.id)))
    let latest = run
    for (const key of keys) latest = yield* release(context, latest, key)
    return latest
  })

const pinBase = (run: Run, task: WorkflowTask) =>
  run.specialists !== undefined &&
  (isMission(task.id) || task.id === "spec" || (task.id === "dev" && task.attempt === 0))

// Only a guarded root can be reloaded to free the places of finished agents.
const spawn = (context: Context, requestId: string, retryRefused: boolean) => {
  const { coordination = null } = context
  const model = coordination === null ? {} : { coordinationModel: coordination }
  return context.guarded === true
    ? context.places.spawn(context.jobs.spawnAgent, requestId, {
        sessions: context.sessions,
        chatId: context.scope.chatId,
        retryRefused,
        concurrency: context.concurrency,
        ...model,
      })
    : context.jobs.spawnAgent(requestId, { retryRefused, ...model })
}

const launch = (context: Context, work: Work, task: WorkflowTask, retryRefused: boolean) =>
  Effect.gen(function* () {
    const { run } = work
    yield* verify(context, run)
    const key = treeKey(run, task.id)
    const owner = yield* context.trees.owner(key)
    const previous = run.flow.events.findLast((e) => "taskId" in e && e.taskId === task.id)
    if (previous?.type === "answer") {
      return yield* continueMission(context, work, task, previous.assignee, owner)
    }
    if (
      owner !== undefined &&
      run.flow.events.some((event) => event.type === "start" && event.assignee === owner)
    )
      return
    yield* checkSpace(context)
    if (context.assertTickets) yield* context.assertTickets([work])
    // Reviewed prerequisites shape only the first checkout of each key. Read them before spawning.
    const bases = context.bases ? yield* context.bases(work) : []
    // A pending save is checked before any agent or copy exists.
    const restoring =
      task.id === "dev" ? yield* planRestore(context, run, task.attempt + 1) : { run }
    yield* context.beforeSend(restoring.run)
    const agent = yield* spawn(context, jobId(run, task, task.attempt + 1), retryRefused)
    const reused = context
      .all()
      .some((item) =>
        item.run.flow.events.some((event) => event.type === "start" && event.assignee === agent.id),
      )
    if (reused) return yield* Effect.fail("Cet enfant a déjà reçu une autre tentative.")
    // Native provisioning can take a full turn. Recheck before allocating or sending any work.
    if (context.assertTickets) yield* context.assertTickets([work])
    yield* context.beforeSend(restoring.run)
    const { tree, run: noted } = yield* acquireFor(context, restoring, task, agent.id, bases)
    const checkBase = pinBase(run, task)
    const pinned = checkBase ? yield* context.pin(noted, tree.head) : noted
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
      if (problem) continue
      yield* isolated(context, id, prepare(context, { id, run }))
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

// An answer starts a new receipted turn on the same child. Keep its lease across questions.
const continueMission = (
  context: Context,
  work: Work,
  task: WorkflowTask,
  id: string,
  owner?: string,
) =>
  Effect.gen(function* () {
    const { run } = work
    if (owner !== id) return yield* Effect.fail("La copie de l’agent n’est plus disponible.")
    yield* checkSpace(context)
    if (context.assertTickets) yield* context.assertTickets([work])
    yield* context.beforeSend(run)
    const thread = yield* context.sessions.read(id)
    if (thread.status.type === "notLoaded") yield* context.jobs.resumeAgent(id)
    const key = treeKey(run, task.id)
    // A question can leave files behind. The answer turn needs a clean copy and the saved changes.
    const kept = yield* keepForAnswer(context, run, id, key, {
      taskId: task.id,
      attempt: task.attempt,
      cause: "question",
    })
    yield* context.trees.preflight(id, key)
    const beforeSend = (started: Run) =>
      Effect.gen(function* () {
        context.onAssigned?.(context.current().map(progress))
        if (context.assertTickets) yield* context.assertTickets([work])
        yield* context.beforeSend(started)
        yield* context.trees.check(id, key)
      })
    yield* assign({ ...context, beforeSend }, kept, task, id)
  })

const prepare = (context: Context, work: Pick<Work, "id" | "run">) =>
  Effect.gen(function* () {
    const run = yield* handoff(context, work.run)
    const spec = run.flow.tasks.find((task) => task.id === "spec")
    if (run.flow.status !== "running" || spec?.status !== "waiting" || !canAutoApprove(run, spec))
      return
    const latest = context.current().find((item) => item.id === work.id)
    if (!latest || latest.run !== run) return
    if (context.assertTickets) yield* context.assertTickets([latest])
    yield* approve(context, run, "policy", verify)
  })
