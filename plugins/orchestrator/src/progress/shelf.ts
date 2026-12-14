import type { WorkflowTask } from "@chatgpt-mod/sdk"

import { pendingShelf, type Run } from "../batch/workflow.ts"

const shown = 12

/** Tell the next development attempt where the previous uncommitted changes are saved. */
export const shelfNote = (run: Run, task: Pick<WorkflowTask, "id">) => {
  const shelf = pendingShelf(run, task)
  if (!shelf) return ""
  const more = shelf.total - Math.min(shelf.paths.length, shown)
  const names =
    shelf.paths.slice(0, shown).join(", ") + (more > 0 ? " et " + String(more) + " autres" : "")
  return [
    "Fichiers de la tentative précédente",
    "La tentative " +
      String(shelf.attempt) +
      " a laissé des modifications sans commit (" +
      names +
      "). Elles sont conservées dans le commit " +
      shelf.revision +
      ", référence " +
      shelf.ref +
      ". Ta copie part de " +
      shelf.base +
      " sans ces modifications.",
    "Pour les reprendre dans ta copie, exécute git diff --binary " +
      shelf.base +
      " " +
      shelf.revision +
      " | git apply",
    "Vérifie-les, garde ce qui sert le ticket, retire le reste, puis termine par un commit.",
  ].join("\n")
}
