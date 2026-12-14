import { Effect } from "effect"

import type { Context } from "./context.ts"
import { stale } from "./store.ts"
import type { Run } from "./workflow.ts"

const moveThem =
  "Rien n’a été supprimé. Ouvrez Copies de travail dans Détails du projet pour retrouver le dossier,"

/** Explain why the uncommitted changes of an attempt could not be set aside. */
const shelveFailure = (error: string) => {
  switch (error) {
    case "Worktree · Dirty":
      return (
        "La copie de l’agent contient des fichiers ignorés par Git, un dépôt imbriqué ou une opération Git en cours. " +
        moveThem +
        " déplacez ces éléments hors de la copie, puis choisissez Reprendre."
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
      return "Mise de côté non confirmée. Vérifiez la copie et les références refs/codex-mod/saved/ du dépôt, puis choisissez Reprendre."
    default:
      return error
  }
}

/**
 * Save the uncommitted changes left by an agent at rest, then record them on its ticket so that
 * the next attempt can apply them. A clean copy changes nothing.
 */
export const keepChanges = (
  context: Context,
  run: Run,
  agentId: string,
  key: string,
  origin: { readonly taskId: string; readonly attempt: number },
) =>
  Effect.gen(function* () {
    const saved = yield* context.trees.shelve(agentId, key).pipe(Effect.mapError(shelveFailure))
    if (saved === null) return run
    const work = context.current().find((item) => item.run === run)
    if (!work) return yield* Effect.fail(stale)
    const { taskId, attempt } = origin
    return yield* context.note(work, { shelved: { taskId, attempt, ...saved } })
  })
