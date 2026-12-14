import type { AcquiredWorktree, WorkflowEvent, WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { Context } from "./context.ts"
import type { SaveCause, SavedChoice, Shelf } from "./saves-model.ts"
import { baseFailure, stale } from "./store.ts"
import { pendingShelf, type Run, treeKey } from "./workflow.ts"

/** Why an attempt ended. A report failure keeps the answer, a turn failure only its status. */
export const causeOf = (event: WorkflowEvent): SaveCause => {
  if (event.type === "succeed") return "leftover"
  if (event.type === "stopped") return "stopped"
  if (event.type === "ask") return "question"
  if (event.type !== "fail") return "error"
  const result: unknown = event.result
  const fields = typeof result === "object" && result !== null ? result : {}
  const error = "error" in fields && typeof fields.error === "string" ? fields.error : ""
  if (error === "interrupted") return "interrupted"
  if (!("answer" in fields)) return "error"
  return error.startsWith("Aucun commit confirmé") ? "blocked" : "report"
}

/** The choice offered by default. An interruption by the person needs an explicit choice. */
export const defaultChoice = (cause: SaveCause | undefined): SavedChoice | undefined =>
  cause === "interrupted" || cause === "stopped" ? undefined : "restore"

export const choiceRequired = (shelf: Shelf) =>
  "L’agent a été interrompu pendant la tentative " +
  String(shelf.attempt) +
  ". Choisissez Reprendre les modifications ou Repartir sans avant de relancer le développement."

const conflict = (shelf: Shelf) =>
  "Les modifications conservées de la tentative " +
  String(shelf.attempt) +
  " ne s’appliquent plus sans conflit sur la branche du ticket. Rien n’a changé. Choisissez Repartir sans, ou Confier la réconciliation à l’agent."

const replaced = (context: Context, run: Run, shelf: Shelf, next: Shelf) =>
  Effect.gen(function* () {
    const work = context.current().find((item) => item.run === run)
    if (!work) return yield* Effect.fail(stale)
    const shelves = (run.shelves ?? []).map((item) =>
      item.revision === shelf.revision ? next : item,
    )
    return yield* context.note(work, { shelves })
  })

/**
 * Record what the next development attempt does with the pending save. A discarded or
 * delegated save is settled now. A restore happens when the host creates the next copy.
 */
export const chooseSaved = (context: Context, run: Run, choice: SavedChoice | undefined) =>
  Effect.gen(function* () {
    const shelf = pendingShelf(run, { id: "dev" })
    if (!shelf) return run
    const chosen = choice ?? defaultChoice(shelf.cause)
    if (chosen === undefined) return yield* Effect.fail(choiceRequired(shelf))
    const next = (run.flow.tasks.find((task) => task.id === "dev")?.attempt ?? shelf.attempt) + 1
    if (chosen === "restore") return yield* replaced(context, run, shelf, { ...shelf, next })
    const state = chosen === "discard" ? "discarded" : "agent"
    return yield* replaced(context, run, shelf, { ...shelf, state, next })
  })

/**
 * Before spawning the next developer, decide whether the host restores the pending save.
 * A conflict is reported before any agent or copy exists. An older host hands the command
 * to the agent instead.
 */
export const planRestore = (context: Context, run: Run, attempt: number) =>
  Effect.gen(function* () {
    const shelf = pendingShelf(run, { id: "dev" })
    if (!shelf) return { run }
    if (defaultChoice(shelf.cause) === undefined && shelf.next !== attempt)
      return yield* Effect.fail(choiceRequired(shelf))
    const features = yield* context.trees.features
    if (!features.has("restore")) {
      const latest = yield* replaced(context, run, shelf, {
        ...shelf,
        state: "agent",
        next: attempt,
      })
      return { run: latest }
    }
    if (features.has("saved-changes")) {
      const view = yield* Effect.result(
        context.trees.inspectSaved(treeKey(run, "dev"), shelf.revision),
      )
      if (view._tag === "Success" && view.success.applies === "conflict")
        return yield* Effect.fail(conflict(shelf))
    }
    return { run, shelf }
  })

const restoreFailure = (shelf: Shelf) => (error: string) =>
  error === "Worktree · Diverged" ? conflict(shelf) : error

/** Acquire the copy of a new agent, with the planned restore, then record it on the ticket. */
export const acquireFor = (
  context: Context,
  plan: { readonly run: Run; readonly shelf?: Shelf },
  task: WorkflowTask,
  agentId: string,
  bases: readonly string[],
) =>
  Effect.gen(function* () {
    const { shelf } = plan
    const tree = yield* context.trees
      .acquire(agentId, treeKey(plan.run, task.id), {
        bases,
        ...(shelf && { restore: shelf.revision }),
      })
      .pipe(Effect.mapError(shelf ? restoreFailure(shelf) : baseFailure(bases)))
    if (task.id !== "dev") return { tree, run: plan.run }
    return { tree, run: yield* recordRestore(context, plan.run, shelf, tree, task.attempt + 1) }
  })

/** Record the restore on the save and the first head of development for reviews. */
const recordRestore = (
  context: Context,
  run: Run,
  shelf: Shelf | undefined,
  tree: AcquiredWorktree,
  attempt: number,
) =>
  Effect.gen(function* () {
    const work = context.current().find((item) => item.run === run)
    if (!work) return yield* Effect.fail(stale)
    const origin = run.origin === undefined ? { origin: tree.origin } : {}
    if (!shelf || !tree.restored)
      return Object.keys(origin).length > 0 ? yield* context.note(work, origin) : run
    const { from, merged, paths, total, skipped, skippedTotal } = tree.restored
    const restored = { target: tree.head, from, merged, paths, total, skipped, skippedTotal }
    const next = { ...shelf, state: "restored", next: attempt, restored } as const
    const shelves = (run.shelves ?? []).map((item) =>
      item.revision === shelf.revision ? next : item,
    )
    return yield* context.note(work, { ...origin, shelves })
  })

/** After an accepted development, note the restored files its commit no longer contains. */
export const noteRemoved = (context: Context, run: Run, attempt: number) =>
  Effect.gen(function* () {
    const shelf = run.shelves?.find((item) => item.state === "restored" && item.next === attempt)
    if (!shelf) return run
    const view = yield* Effect.result(
      context.trees.inspectSaved(treeKey(run, "dev"), shelf.revision),
    )
    if (view._tag === "Failure") return run
    const removed = view.success.files
      .filter((file) => file.restorable && file.change !== "deleted" && file.atHead === "missing")
      .map(({ path }) => path)
    if (removed.length === 0) return run
    return yield* replaced(context, run, shelf, { ...shelf, removed })
  })
