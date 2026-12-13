import {
  type AgentScope,
  type AgentWorktrees,
  openAgentJobs,
  openStorage,
  type PluginContext,
  Sessions,
  type SessionWorkflow,
  type Storage,
  TrackerSource,
  type TrackerTicket,
} from "@chatgpt-mod/sdk"
import { Effect, Schema, type Scope, Semaphore } from "effect"

import { type Problem, type Work, explain, loadBatch, sourceKey, stale } from "./batch-journal.ts"
import { progress } from "./batch-progress.ts"
import { schedule } from "./batch-schedule.ts"
import { type Context as BatchContext, checkedCommit, decide, reconcile } from "./batch-work.ts"
import { canDelegate, type TicketAction, type TicketProgress } from "./board.ts"
import { SpecialistCount, currentTask, treeKey } from "./journal.ts"

type Services = Sessions | Storage | PluginContext | SessionWorkflow | Scope.Scope
type Command = Effect.Effect<void, string>
interface Batch {
  readonly read: Effect.Effect<readonly TicketProgress[], string>
  readonly start: (tickets: readonly TrackerTicket[]) => Command
  readonly act: (
    ticket: TrackerTicket,
    action: TicketAction,
    note?: string,
    expectedRevision?: number,
    missionId?: string,
  ) => Command
  readonly reconcile: Command
}

const scopeOf = (sessions: Sessions["Service"], chatId: string) =>
  Effect.gen(function* () {
    const thread = yield* sessions.read(chatId)
    const projectId = thread.projectId ?? thread.cwd
    if (thread.id !== chatId || thread.parentThreadId !== null || !projectId.trim())
      return yield* Effect.fail("Conversation parente ou projet invalide.")
    return { chatId, projectId }
  })

const protection = (sessions: Sessions["Service"], { chatId, projectId }: AgentScope) =>
  Effect.gen(function* () {
    const scope = yield* scopeOf(sessions, chatId)
    const result = yield* sessions.protection(chatId)
    if (scope.projectId !== projectId || !canDelegate(result) || result.chatId !== chatId)
      return yield* Effect.fail("Protection de la conversation non confirmée. Exécution bloquée.")
    return result.status
  }).pipe(Effect.mapError(explain))

type Operation = (context: BatchContext) => Effect.Effect<void, Problem>

const describe = (trees: AgentWorktrees, item: Work) => {
  const row = progress(item)
  if (row.state !== "ready") return Effect.succeed(row)
  return trees
    .owner(treeKey(item.run, currentTask(item.run)?.id ?? ""))
    .pipe(
      Effect.map((agent) =>
        agent === undefined
          ? row
          : { ...row, detail: "En attente de la libération du worktree de l’agent " + agent + "." },
      ),
    )
}

const bind = (
  snapshot: ReturnType<typeof loadBatch>,
  execute: (operation: Operation, retryTicket?: string) => Command,
  trees: AgentWorktrees,
): Batch => {
  const seen = new Map<string, number>()
  const read = snapshot.pipe(
    Effect.flatMap((journal) =>
      Effect.forEach(journal.current(), (item) => {
        seen.set(item.id, item.run.revision)
        return describe(trees, item)
      }),
    ),
    Effect.mapError(explain),
  )
  const start = (tickets: readonly TrackerTicket[]) =>
    execute((context) =>
      Effect.gen(function* () {
        if (context.assertTickets) yield* context.assertTickets(tickets)
        yield* context.add(tickets)
      }),
    )
  const act: Batch["act"] = (ticket, action, note = "", expectedRevision, missionId) => {
    if (action === "start") return start([ticket])
    return execute(
      (context) =>
        Effect.gen(function* () {
          const work = context.current().find((item) => item.id === ticket.id)
          if (!work || work.run.revision !== (expectedRevision ?? seen.get(ticket.id)))
            return yield* Effect.fail(stale)
          if (action !== "stop" && action !== "pause") {
            if (work.version !== ticket.version || ticket.state !== "open")
              return yield* Effect.fail(stale)
            if (context.assertTickets) yield* context.assertTickets([work])
          }
          yield* decide(context, work, action, note, missionId)
        }),
      action === "resume" ? ticket.id : undefined,
    )
  }
  return { read, start, act, reconcile: execute(reconcile) }
}

export const openBatch = (
  chatId: string,
  source: TrackerSource,
  concurrency: number,
  resources: Pick<BatchContext, "trees" | "evidence" | "onAssigned" | "assertTickets">,
  projectId: string,
  specialists = 0,
): Effect.Effect<Batch, string, Services> =>
  Effect.gen(function* () {
    if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 12)
      return yield* Effect.fail("La limite doit être comprise entre 1 et 12.")
    if (!Schema.is(SpecialistCount)(specialists))
      return yield* Effect.fail("Nombre de spécialistes invalide.")
    if (!Schema.is(TrackerSource)(source)) return yield* Effect.fail("Source invalide.")
    const sessions = yield* Sessions
    const scope = yield* scopeOf(sessions, chatId)
    if (scope.projectId !== projectId)
      return yield* Effect.fail("Le projet de la conversation a changé.")
    const storage = yield* openStorage(scope)
    const jobs = yield* openAgentJobs(scope)
    const { trees } = resources
    const check = protection(sessions, scope).pipe(
      Effect.tap(() =>
        trees.available.pipe(
          Effect.filterOrFail(Boolean, () => "Accès aux worktrees du projet non confirmé."),
        ),
      ),
    )
    const snapshot = loadBatch(storage, sourceKey(source), check.pipe(Effect.asVoid), specialists)
    const mutex = yield* Semaphore.make(1)
    const execute = (operation: Operation, retryTicket?: string) =>
      Effect.gen(function* () {
        const level = yield* check
        const current = {
          ...resources,
          ...(yield* snapshot),
          sessions,
          scope,
          jobs,
          usage: storage.usage,
          guarded: level === "guarded",
        }
        const context = { ...current, commit: checkedCommit(current) }
        yield* operation(context)
        yield* schedule(context, concurrency, retryTicket)
      }).pipe(Effect.mapError(explain), Semaphore.withPermit(mutex))
    return bind(snapshot, execute, trees)
  }).pipe(Effect.mapError(explain))
