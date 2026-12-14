import type { CheckpointedChanges, ShelvedChanges } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { Context } from "./context.ts"
import type { SaveCause, Shelf } from "./saves-model.ts"
import { stale } from "./store.ts"
import type { Run } from "./workflow.ts"

const moveThem =
  "Rien n’a été supprimé. Ouvrez Copies de travail dans Détails du projet pour retrouver le dossier,"

/** Explain why the uncommitted changes of an attempt could not be set aside. */
const shelveFailure = (error: string) => {
  switch (error) {
    case "Worktree · Dirty":
      return (
        "La copie de l’agent contient des fichiers ignorés par Git qui n’ont pas pu être déplacés, un dépôt imbriqué, une opération Git en cours ou un fichier modifié pendant l’enregistrement. " +
        moveThem +
        " déplacez ces éléments hors de la copie si besoin, puis choisissez Reprendre."
      )
    case "Worktree · InvalidRequest":
      return (
        "Cette version de chatgpt-mod ne sait pas mettre de côté les fichiers d’une tentative. Mettez chatgpt-mod à jour. " +
        moveThem +
        " ou déplacez les fichiers non enregistrés hors de la copie, puis choisissez Reprendre."
      )
    case "Worktree · PermissionDenied":
      return (
        "Un filtre, une inclusion ou un hook configuré dans le dépôt empêche de mettre de côté les fichiers de la tentative. " +
        moveThem +
        " déplacez-les hors de la copie, puis choisissez Reprendre."
      )
    case "Worktree · Unconfirmed":
      return "Mise de côté non confirmée. Les sauvegardes retrouvées sont listées sur la fiche. Vérifiez la copie, puis choisissez Reprendre."
    default:
      return error
  }
}

export interface Origin {
  readonly taskId: string
  readonly attempt: number
  readonly cause: SaveCause
}

const latestOf = (context: Context, run: Run) =>
  Effect.gen(function* () {
    const work = context.current().find((item) => item.run === run)
    if (!work) return yield* Effect.fail(stale)
    return work
  })

const shelfOf = (saved: ShelvedChanges, { taskId, attempt, cause }: Origin): Shelf => ({
  taskId,
  attempt,
  ...saved,
  state: cause === "leftover" ? "leftover" : "pending",
  cause,
})

// A repeated request may return a save already in the journal. Keep one entry per revision.
const addShelves = (context: Context, run: Run, saves: readonly Shelf[]) =>
  Effect.gen(function* () {
    const known = new Set([
      ...(run.shelves ?? []).map(({ revision }) => revision),
      ...(run.checkpoints ?? []).map(({ revision }) => revision),
    ])
    const fresh = saves.filter(({ revision }) => !known.has(revision))
    if (fresh.length === 0) return run
    const work = yield* latestOf(context, run)
    return yield* context.note(work, { shelves: [...(run.shelves ?? []), ...fresh] })
  })

/** Move files ignored by Git out of the copy when the host can. Nothing is ever deleted. */
const parkIgnored = (context: Context, run: Run, agentId: string, key: string, origin: Origin) =>
  Effect.gen(function* () {
    const features = yield* context.trees.features
    if (!features.has("park-ignored")) return run
    const parked = yield* context.trees
      .parkIgnored(agentId, key)
      .pipe(Effect.mapError(shelveFailure))
    if (parked === null) return run
    const work = yield* latestOf(context, run)
    const entry = { taskId: origin.taskId, attempt: origin.attempt, ...parked }
    return yield* context.note(work, { parked: [...(run.parked ?? []), entry] })
  })

// A lost reply may hide a save. Reading the saves of the key is safe and never repeats it.
const recoverLost = (context: Context, run: Run, key: string, origin: Origin) =>
  Effect.gen(function* () {
    const features = yield* context.trees.features
    if (!features.has("saved-changes")) return
    const found = yield* Effect.result(context.trees.savedChanges(key))
    if (found._tag === "Failure") return
    yield* addShelves(
      context,
      run,
      found.success.map((saved) => shelfOf(saved, origin)),
    ).pipe(Effect.ignore)
  })

/**
 * Save the uncommitted changes left by an agent at rest, then record them on its ticket so that
 * the next attempt can take them. Ignored files are moved first. A clean copy changes nothing.
 */
export const keepChanges = (
  context: Context,
  run: Run,
  agentId: string,
  key: string,
  origin: Origin,
) =>
  Effect.gen(function* () {
    const parked = yield* parkIgnored(context, run, agentId, key, origin)
    const result = yield* Effect.result(context.trees.shelve(agentId, key))
    if (result._tag === "Failure") {
      if (result.failure === "Worktree · Unconfirmed")
        yield* recoverLost(context, parked, key, origin)
      return yield* Effect.fail(shelveFailure(result.failure))
    }
    if (result.success === null) return parked
    return yield* addShelves(context, parked, [shelfOf(result.success, origin)])
  })

// An older host cannot keep the files in place. The same agent receives the command instead.
const setAsideForAnswer = (
  context: Context,
  run: Run,
  agentId: string,
  key: string,
  origin: Origin,
) =>
  Effect.gen(function* () {
    const latest = yield* keepChanges(context, run, agentId, key, origin)
    const shelf = latest.shelves?.at(-1)
    if (
      shelf?.cause !== "question" ||
      shelf.state !== "pending" ||
      shelf.attempt !== origin.attempt
    )
      return latest
    const work = yield* latestOf(context, latest)
    const next = { ...shelf, state: "agent", next: origin.attempt + 1 } as const
    return yield* context.note(work, { shelves: [...(latest.shelves ?? []).slice(0, -1), next] })
  })

const checkpointOf = (changes: CheckpointedChanges, saved: ShelvedChanges, origin: Origin) => ({
  taskId: origin.taskId,
  attempt: origin.attempt,
  revision: saved.revision,
  head: changes.head,
  paths: saved.paths,
  total: saved.total,
  skipped: changes.skipped,
  skippedTotal: changes.skippedTotal,
})

/**
 * Before an answer to the same agent, record its copy on the branch and keep its files in
 * place. A host without this capability sets the changes aside instead.
 */
export const keepForAnswer = (
  context: Context,
  run: Run,
  agentId: string,
  key: string,
  origin: Origin,
) =>
  Effect.gen(function* () {
    const features = yield* context.trees.features
    if (!features.has("checkpoint"))
      return yield* setAsideForAnswer(context, run, agentId, key, origin)
    const parked = yield* parkIgnored(context, run, agentId, key, origin)
    const changes = yield* context.trees
      .checkpoint(agentId, key)
      .pipe(Effect.mapError(shelveFailure))
    if (changes === null || changes.saved === null) return parked
    const entry = checkpointOf(changes, changes.saved, origin)
    const work = yield* latestOf(context, parked)
    return yield* context.note(work, { checkpoints: [...(parked.checkpoints ?? []), entry] })
  })
