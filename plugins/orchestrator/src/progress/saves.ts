import { defaultChoice } from "../batch/restore.ts"
import type { Shelf } from "../batch/saves-model.ts"
import { pendingShelf, type Run } from "../batch/workflow.ts"
import type { SaveRow } from "../tracking/board.ts"

const row = (shelf: Shelf, pending: boolean): SaveRow => ({
  revision: shelf.revision,
  attempt: shelf.attempt,
  paths: shelf.paths.slice(0, 12),
  total: shelf.total,
  state: shelf.state ?? "pending",
  ...(shelf.next !== undefined && { next: shelf.next }),
  ...(shelf.restored && {
    restored: {
      merged: shelf.restored.merged,
      total: shelf.restored.total,
      skipped: shelf.restored.skipped.slice(0, 12),
      skippedTotal: shelf.restored.skippedTotal,
    },
  }),
  ...(shelf.removed && shelf.removed.length > 0 && { removed: shelf.removed }),
  ...(pending && {
    pending: true,
    choice: shelf.next !== undefined || defaultChoice(shelf.cause) !== undefined ? "restore" : null,
  }),
})

/** Saves and moved files of a ticket, in the order they were made. */
export const savesRow = (run: Run) => {
  const pending = pendingShelf(run, { id: "dev" })
  const saves = (run.shelves ?? [])
    .filter((shelf) => shelf.state !== "dropped")
    .map((shelf) => row(shelf, shelf === pending))
  const parked = (run.parked ?? []).map(({ attempt, path, entries, total }) => ({
    attempt,
    path,
    entries: entries.slice(0, 12),
    total,
  }))
  return {
    ...(saves.length > 0 && { saves }),
    ...(parked.length > 0 && { parked }),
  }
}
