import { lastPublicTurnMessage, type WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect, Equal, Schema } from "effect"

import { matchesAssignment, matchesJob, type Target } from "../agent/target.ts"
import { outcome } from "../progress/reports.ts"
import { keepScope, type AgentQuestion } from "../tracking/board.ts"
import type { Context } from "./context.ts"
import { stale } from "./store.ts"
import { jobId, treeKey, type Exchange, type Run } from "./workflow.ts"

const request = Schema.is(
  Schema.Struct({
    question: Schema.NonEmptyString,
    context: Schema.String,
    scopeChange: Schema.Boolean,
    turnId: Schema.NonEmptyString,
  }),
)

const project = (run: Run, task: WorkflowTask): AgentQuestion[] => {
  if (task.status !== "input" || task.assignee === null || !request(task.result)) return []
  const id = jobId(run, task)
  const log = run.exchanges?.filter((row) => row.jobId === id) ?? []
  const { question, context, scopeChange } = task.result
  return [
    {
      taskId: task.id,
      jobId: id,
      agentId: task.assignee,
      attempt: task.attempt,
      question,
      context,
      scopeChange,
      discussing: log.some((row) => row.reply === undefined),
      dialogue: log.flatMap(({ prompt, reply }) =>
        reply === undefined ? [] : [{ prompt, reply }],
      ),
    },
  ]
}
export const questionsOf = (run: Run) => {
  const questions = run.flow.tasks.flatMap((task) => project(run, task))
  const answers = run.flow.events.flatMap((event) =>
    event.type === "answer"
      ? [
          {
            jobId: [run.flow.runId, event.taskId, event.attempt].join("/"),
            agentId: event.assignee,
            answer: event.answer,
          },
        ]
      : [],
  )
  return { ...(questions.length > 0 && { questions }), ...(answers.length > 0 && { answers }) }
}

const questionProof = (ctx: Context, run: Run, task: WorkflowTask, target: Target) =>
  Effect.gen(function* () {
    const job = yield* ctx.jobs.reconcile(target.jobId)
    if (
      !matchesJob(task, run, job, ctx.scope) ||
      job.status !== "completed" ||
      job.agentId === ctx.scope.chatId
    )
      return yield* Effect.fail(stale)
    const turn = yield* ctx.evidence.result(job)
    const [event] = outcome(run, task, job.agentId, turn)
    if (event?.type !== "ask" || !Equal.equals(event.result, task.result))
      return yield* Effect.fail(stale)
    yield* ctx.trees.check(job.agentId, treeKey(run, task.id))
    yield* ctx.beforeSend(run)
  })

const unknown = "Discussion non confirmée. Vérifiez le tour de l’agent avant de continuer."
const response = (ctx: Context, exchange: Exchange) =>
  Effect.gen(function* () {
    const job = yield* ctx.jobs.reconcile(exchange.id)
    if (!job.readOnly || job.agentId !== exchange.agentId || job.parentId !== ctx.scope.chatId)
      return yield* Effect.fail(stale)
    if (job.status === "inProgress" || job.status === "interrupting") return
    if (job.status !== "completed") return "Discussion interrompue."
    const turn = yield* ctx.evidence.result(job)
    return lastPublicTurnMessage(turn)?.text.trim() ?? "L’agent n’a donné aucune précision."
  })

export const syncExchanges = (ctx: Context, run: Run) =>
  Effect.gen(function* () {
    let current = run
    for (const entry of run.exchanges ?? []) {
      if (entry.reply !== undefined) continue
      const reply = yield* response(ctx, entry)
      if (reply === undefined) continue
      const next = (current.exchanges ?? []).map((row) =>
        row.id === entry.id ? Object.assign({}, row, { reply }) : row,
      )
      current = yield* ctx.dialogue(current, next)
    }
    return current
  })

const converse = (ctx: Context, run: Run, target: Target, prompt: string) =>
  Effect.gen(function* () {
    const { jobId: id, agentId } = target
    const thread = yield* ctx.sessions.read(agentId)
    if (thread.status.type === "notLoaded") yield* ctx.jobs.resumeAgent(agentId)
    const exchanges = run.exchanges ?? []
    const entry = {
      id: id + "/discussion/" + String(exchanges.length + 1),
      jobId: id,
      agentId,
      prompt,
    }
    // Reserve the conversation before dispatch, in the same CAS as answers and cancellation.
    const reserved = yield* ctx.dialogue(run, [...exchanges, entry])
    const text = [
      "Discussion en lecture seule sur ta dernière question. Explique les alternatives à la personne.",
      "Ne modifie rien, ne reprends pas le travail et ne rends pas de livrable. Réponds en texte.",
      prompt,
    ].join("\n")
    const sent = yield* Effect.result(
      ctx
        .beforeSend(reserved)
        .pipe(
          Effect.andThen(
            ctx.jobs.dispatch(entry.id, agentId, text, { worktree: true, readOnly: true }),
          ),
        ),
    )
    if (sent._tag === "Failure") {
      if ((yield* ctx.jobs.read(entry.id)) === undefined) yield* ctx.dialogue(reserved, exchanges)
      return yield* Effect.fail(unknown)
    }
    yield* syncExchanges(ctx, reserved)
  })

export const clarify = (
  ctx: Context,
  run: Run,
  action: "discuss" | "answer",
  text: string,
  target?: Target,
) =>
  Effect.gen(function* () {
    const task = run.flow.tasks.find((item) => item.id === target?.missionId)
    if (!task || !target || !matchesAssignment(target, run, task) || run.flow.status !== "running")
      return yield* Effect.fail(stale)
    const [item] = project(run, task)
    if (!item || item.discussing === true || !text.trim()) return yield* Effect.fail(stale)
    yield* questionProof(ctx, run, task, target)
    if (action === "discuss") return yield* converse(ctx, run, target, text.trim())
    if (item.scopeChange && text !== keepScope)
      return yield* Effect.fail("Arrêtez ce travail avant de remplacer son périmètre.")
    yield* ctx.commit(run, {
      type: "answer",
      taskId: task.id,
      assignee: item.agentId,
      attempt: task.attempt,
      answer: text.trim(),
    })
  })

export const interruptDiscussion = (ctx: Context, run: Run) =>
  Effect.gen(function* () {
    for (const entry of run.exchanges ?? []) {
      if (entry.reply !== undefined) continue
      const job = yield* ctx.jobs.reconcile(entry.id)
      if (job.agentId !== entry.agentId || job.parentId !== ctx.scope.chatId)
        return yield* Effect.fail(stale)
      if (job.status === "inProgress") yield* ctx.jobs.interrupt(entry.id)
      if (job.status === "inProgress" || job.status === "interrupting")
        return yield* Effect.fail(
          "Discussion en cours d’arrêt. Confirmez l’arrêt du ticket après la fin du tour.",
        )
    }
  })
