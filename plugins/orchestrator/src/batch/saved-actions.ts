import { Effect } from "effect"

import type { Context, Decision, Work } from "./context.ts"
import { chooseSaved, choiceRequired, defaultChoice } from "./restore.ts"
import type { SavedChoice } from "./saves-model.ts"
import { integrationFailure, stale } from "./store.ts"
import { verify } from "./verdict.ts"
import { pendingShelf, reviewedRevision, type Run, treeKey } from "./workflow.ts"

const choices: Partial<Record<Decision, SavedChoice>> = {
  restoreSaved: "restore",
  discardSaved: "discard",
  delegateSaved: "agent",
}

/** A pending save whose cause has no default choice must be settled before any relaunch. */
export const requireChoice = (run: Run) => {
  const shelf = pendingShelf(run, { id: "dev" })
  if (!shelf || shelf.next !== undefined || defaultChoice(shelf.cause) !== undefined)
    return Effect.void
  return Effect.fail(choiceRequired(shelf))
}

/**
 * Record the choice made for the pending save, then relaunch as Reprendre or Demander une
 * correction would. A development already waiting for a place only needs the choice.
 */
const relaunch = <E>(
  context: Context,
  work: Work,
  choice: SavedChoice,
  retry: (work: Work) => Effect.Effect<void, E>,
) =>
  Effect.gen(function* () {
    const latest = yield* chooseSaved(context, work.run, choice)
    const current = context.current().find((item) => item.run === latest)
    if (!current) return yield* Effect.fail(stale)
    const dev = latest.flow.tasks.find((task) => task.id === "dev")
    if (dev?.status === "pending") {
      if (current.problem !== "") yield* context.mark(latest, "")
      return
    }
    yield* retry(current)
    // Reprendre first clears a problem, such as an unconfirmed save. Then relaunch once.
    const after = context.current().find((item) => item.id === current.id)
    const failed = after?.run.flow.tasks.find((task) => task.id === "dev")?.status === "failed"
    if (current.problem !== "" && after?.problem === "" && failed) yield* retry(after)
  })

const dropFailure = (error: string) =>
  error === "Worktree · Unsupported" || error === "Worktree · InvalidRequest"
    ? "Cette version de chatgpt-mod ne sait pas supprimer une sauvegarde. Supprimez la référence à la main si besoin."
    : error === "Worktree · Conflict"
      ? "La référence de cette sauvegarde a changé dans le dépôt. Rien n’a été supprimé."
      : error

/** Remove a save on explicit request. Its commit stays reachable while a branch contains it. */
const dropSave = (context: Context, work: Work, revision: string) =>
  Effect.gen(function* () {
    const { run } = work
    const shelf = run.shelves?.find((item) => item.revision === revision)
    if (!shelf || shelf.state === "dropped") return yield* Effect.fail("Sauvegarde introuvable.")
    yield* context.trees.dropSaved(treeKey(run, "dev"), revision).pipe(Effect.mapError(dropFailure))
    const dropped = { ...shelf, state: "dropped" as const }
    const shelves = (run.shelves ?? []).map((item) => (item === shelf ? dropped : item))
    yield* context.note(work, { shelves })
  })

// Recheck every proof first. The review verdict must still describe this revision.
const integrate = (context: Context, work: Work) =>
  Effect.gen(function* () {
    const revision = reviewedRevision(work.run)
    if (revision === undefined)
      return yield* Effect.fail("Seul un ticket terminé avec une révision revue peut être intégré.")
    yield* verify(context, work.run)
    const result = yield* context.trees
      .integrate(treeKey(work.run, "review"), revision)
      .pipe(Effect.mapError(integrationFailure(revision)))
    yield* context.note(work, { integrated: result })
  })

type Branch = "integrate" | "dropSaved" | "restoreSaved" | "discardSaved" | "delegateSaved"
export const isBranchDecision = (action: Decision): action is Branch =>
  action === "integrate" || action === "dropSaved" || choices[action] !== undefined

/** Decisions on the ticket branch: integration and the fate of saved changes. */
export const branchDecision = <E>(
  context: Context,
  work: Work,
  action: Branch,
  note: string,
  retry: (work: Work) => Effect.Effect<void, E>,
) => {
  if (action === "integrate") return integrate(context, work)
  if (action === "dropSaved") return dropSave(context, work, note)
  const choice = choices[action]
  if (choice === undefined) return Effect.fail("Action inconnue.")
  return relaunch(context, work, choice, retry)
}
