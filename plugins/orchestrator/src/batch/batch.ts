import {
  type AgentScope,
  type AgentWorktrees,
  openAgentJobs,
  openStorage,
  type PluginContext,
  type SavedChangesView,
  Sessions,
  type SessionWorkflow,
  type Storage,
  TrackerSource,
  type TrackerTicket,
} from "@chatgpt-mod/sdk"
import { Effect, Schema, type Scope, Semaphore } from "effect"

import { matchesWork, type Target } from "../agent/target.ts"
import { progress, waitingOnOwner } from "../progress/ticket.ts"
import { canDelegate, type TicketAction, type TicketProgress } from "../tracking/board.ts"
import type { Context as BatchContext } from "./context.ts"
import { decide, reconcile } from "./decisions.ts"
import { checkedCommit, schedule } from "./schedule.ts"
import {
  type Override,
  type Problem,
  type Work,
  explain,
  loadBatch,
  sourceKey,
  stale,
} from "./store.ts"
import { type Run, SpecialistCount, currentTask, treeKey } from "./workflow.ts"

type Services = Sessions | Storage | PluginContext | SessionWorkflow | Scope.Scope
type Command = Effect.Effect<void, string>
interface Batch {
  readonly read: Effect.Effect<readonly TicketProgress[], string>
  readonly start: (tickets: readonly TrackerTicket[], override?: Override) => Command
  readonly act: (
    ticket: TrackerTicket,
    action: TicketAction,
    note?: string,
    expectedRevision?: number,
    missionId?: string,
    target?: Target,
  ) => Command
  readonly reconcile: Command
  /** Read-only view of a save of a ticket of this chat. */
  readonly inspect: (ticketId: string, revision: string) => Effect.Effect<SavedChangesView, string>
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
  return trees.owner(treeKey(item.run, currentTask(item.run)?.id ?? "")).pipe(
    Effect.map((agent) =>
      agent === undefined
        ? row
        : {
            ...row,
            ...waitingOnOwner(agent),
          },
    ),
  )
}

// Saves belong to the development key of the ticket.
const inspectWith =
  (snapshot: ReturnType<typeof loadBatch>, trees: AgentWorktrees): Batch["inspect"] =>
  (ticketId, revision) =>
    snapshot.pipe(
      Effect.mapError(explain),
      Effect.flatMap((journal) => {
        const work = journal.current().find((item) => item.id === ticketId)
        if (!work) return Effect.fail(stale)
        return trees
          .inspectSaved(treeKey(work.run, "dev"), revision)
          .pipe(
            Effect.mapError((error) =>
              error === "Worktree · Unsupported" || error === "Worktree · InvalidRequest"
                ? "Cette version de chatgpt-mod ne sait pas afficher une sauvegarde."
                : error,
            ),
          )
      }),
    )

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
  const start: Batch["start"] = (tickets, override) =>
    execute((context) =>
      Effect.gen(function* () {
        if (context.assertTickets) yield* context.assertTickets(tickets, "reserve")
        yield* context.add(tickets, override)
      }),
    )
  const act: Batch["act"] = (ticket, action, note = "", expectedRevision, missionId, target) => {
    if (action === "start") return start([ticket])
    return execute(
      (context) =>
        Effect.gen(function* () {
          const work = context.current().find((item) => item.id === ticket.id)
          if (!work || work.run.revision !== (expectedRevision ?? seen.get(ticket.id)))
            return yield* Effect.fail(stale)
          if (target && !matchesWork(target, context.scope, work, missionId))
            return yield* Effect.fail(stale)
          // Integration concerns reviewed code. A later edit or closure of the ticket does not block it.
          if (!["stop", "pause", "integrate", "dropSaved"].includes(action)) {
            if (work.version !== ticket.version || ticket.state !== "open")
              return yield* Effect.fail(stale)
            if (context.assertTickets) yield* context.assertTickets([work])
          }
          yield* decide(context, work, action, note, missionId, target)
        }),
      action === "resume" ? ticket.id : undefined,
    )
  }
  return { read, start, act, reconcile: execute(reconcile), inspect: inspectWith(snapshot, trees) }
}

const guardDeliveries = (current: BatchContext): BatchContext => {
  const guarded = {
    ...current,
    beforeSend: (run: Work["run"]) =>
      Effect.gen(function* () {
        yield* current.beforeSend(run)
        const item = current.current().find((w) => w.run.flow.runId === run.flow.runId)
        if (item && current.assertTickets && run.flow.status === "running")
          yield* current.assertTickets([item], "settle")
      }),
  }
  return { ...guarded, commit: checkedCommit(guarded) }
}
const checkResources = (sessions: Sessions["Service"], scope: AgentScope, trees: AgentWorktrees) =>
  protection(sessions, scope).pipe(
    Effect.tap(() =>
      trees.available.pipe(
        Effect.filterOrFail(Boolean, () => "Accès aux worktrees du projet non confirmé."),
      ),
    ),
  )

type BatchResources = Pick<
  BatchContext,
  "trees" | "evidence" | "onAssigned" | "assertTickets" | "bases" | "coordination"
>

export const openBatch = (
  chatId: string,
  source: TrackerSource,
  concurrency: number,
  resources: BatchResources,
  projectId: string,
  specialists = 0,
  approval: NonNullable<Run["approval"]> = "review",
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
    const check = checkResources(sessions, scope, trees)
    const snapshot = loadBatch(
      storage,
      sourceKey(source),
      check.pipe(Effect.asVoid),
      specialists,
      approval,
    )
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
          concurrency,
        }
        const context = guardDeliveries(current)
        yield* operation(context)
        yield* schedule(context, concurrency, retryTicket)
      }).pipe(Effect.mapError(explain), Semaphore.withPermit(mutex))
    return bind(snapshot, execute, trees)
  }).pipe(Effect.mapError(explain))
