import type { WorkflowTask } from "@chatgpt-mod/sdk"

import type { Checkpoint, Parked, Shelf } from "../batch/saves-model.ts"
import { development, type Run } from "../batch/workflow.ts"

const shown = 12

const names = (paths: readonly string[], total: number) => {
  const more = total - Math.min(paths.length, shown)
  return paths.slice(0, shown).join(", ") + (more > 0 ? " et " + String(more) + " autres" : "")
}

const causes: Readonly<Record<string, string>> = {
  report: "son rapport a été refusé",
  error: "son tour s’est terminé en erreur",
  blocked: "elle a déclaré un blocage",
  interrupted: "elle a été interrompue",
  stopped: "elle a été arrêtée",
  question: "elle a posé une question",
}

const skippedNote = ({ ref, restored }: Shelf) =>
  restored === undefined || restored.skippedTotal === 0
    ? ""
    : "L’hôte n’a pas repris " +
      names(restored.skipped, restored.skippedTotal) +
      ", car il n’enregistre pas ce type de fichier. Ces fichiers restent dans " +
      ref +
      ". Ne les recrée que si le ticket l’exige."

const restoredNote = (shelf: Shelf) => {
  const { attempt, revision, restored, cause } = shelf
  if (!restored) return ""
  return [
    "Reprise de la tentative " + String(attempt),
    "Ta copie contient déjà le travail laissé sans commit par la tentative " +
      String(attempt) +
      ". L’hôte l’a enregistré dans le commit " +
      restored.target +
      ", qui est ton HEAD actuel. Les fichiers repris sont " +
      names(restored.paths, restored.total) +
      ".",
    restored.merged
      ? "La branche avait avancé. L’hôte a combiné ce travail avec " +
        restored.from +
        " sans conflit."
      : "",
    skippedNote(shelf),
    cause && causes[cause] !== undefined
      ? "La tentative " + String(attempt) + " a échoué car " + causes[cause] + "."
      : "",
    "Relis ce travail et lance les tests avant toute modification. Complète-le ou corrige-le dans un nouveau commit. Si le ticket est déjà couvert, ne crée pas de commit vide et rends la révision HEAD actuelle.",
    revision === restored.target
      ? ""
      : "La sauvegarde complète reste dans le commit " + revision + ".",
  ]
    .filter((line) => line !== "")
    .join("\n")
}

const discardedNote = ({ attempt }: Shelf) =>
  "La personne a choisi d’écarter les modifications de la tentative " +
  String(attempt) +
  ". Ne les cherche pas dans les références Git et ne les réapplique pas."

/** The command an agent runs itself when the host cannot restore, in a form safe on Windows. */
const agentNote = ({ attempt, base, revision, ref, paths, total }: Shelf) =>
  [
    "Fichiers de la tentative " + String(attempt),
    "La tentative " +
      String(attempt) +
      " a laissé des modifications sans commit (" +
      names(paths, total) +
      "). Elles sont conservées dans le commit " +
      revision +
      ", référence " +
      ref +
      ". Ta copie part de " +
      base +
      " sans ces modifications.",
    "Pour les reprendre, exécute git diff --binary " +
      base +
      " " +
      revision +
      ' | git apply. Sous Windows, exécute cmd /c "git diff --binary ' +
      base +
      " " +
      revision +
      ' | git apply".',
    "N’utilise ni --reject ni --3way. Si la commande échoue, n’applique rien fichier par fichier et signale l’échec dans evidence.",
    "Vérifie ces modifications, garde ce qui sert le ticket et retire le reste.",
  ].join("\n")

const checkpointNote = ({ head, skipped, skippedTotal }: Checkpoint) =>
  [
    "Tes fichiers sont toujours là. Pour garder la copie propre, l’hôte les a enregistrés dans le commit " +
      head +
      " de ta branche. Continue à partir de là.",
    skippedTotal === 0
      ? ""
      : "L’hôte a retiré de ta copie " +
        names(skipped, skippedTotal) +
        ", qu’il n’enregistre pas sur la branche. Ne les recrée que si le ticket l’exige.",
  ]
    .filter((line) => line !== "")
    .join("\n")

const parkedNote = ({ path, entries, total }: Parked) =>
  "Les fichiers ignorés par Git (" +
  names(entries, total) +
  ") ont été déplacés hors de ta copie dans " +
  path +
  ". Réinstalle les dépendances si les tests en ont besoin."

/** What the next development attempt must know about the changes of earlier attempts. */
export const shelfNote = (run: Run, task: Pick<WorkflowTask, "id" | "attempt">) => {
  if (task.id !== "dev") return ""
  const next = task.attempt + 1
  const lines = (run.shelves ?? [])
    .filter((shelf) => shelf.taskId === "dev" && shelf.next === next)
    .map((shelf) => {
      if (shelf.state === "restored") return restoredNote(shelf)
      if (shelf.state === "discarded") return discardedNote(shelf)
      return shelf.state === "agent" ? agentNote(shelf) : ""
    })
  const kept = (run.checkpoints ?? [])
    .filter((item) => item.taskId === "dev" && item.attempt === task.attempt)
    .map(checkpointNote)
  const moved = (run.parked ?? [])
    .filter((item) => item.taskId === "dev" && item.attempt === task.attempt)
    .map(parkedNote)
  return [...lines, ...kept, ...moved].filter((line) => line !== "").join("\n")
}

// The ticket range can hold saved work restored by the host, not only the last commit.
export const reviewRange = (run: Run, task: Pick<WorkflowTask, "id">) => {
  const version = development(run)?.version
  if (task.id !== "review" || run.origin === undefined || version === undefined || version === null)
    return ""
  return (
    "Relis git diff " +
    run.origin +
    " " +
    version +
    ". Cette plage contient chaque commit du ticket, y compris le travail repris d’une tentative précédente."
  )
}
