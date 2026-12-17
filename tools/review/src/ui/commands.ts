import { content } from "../core/timeline.ts"
import type { Shot } from "../model.ts"
import type { Journal } from "./journal.ts"
const reviewedShots = (j: Journal) =>
  j.shots.filter((s) => {
    const e = j.snapshot().entries[s.id]
    return e !== undefined && content(e.review)
  })
export const componentShots = (j: Journal, s: Shot) =>
  reviewedShots(j).filter((row) =>
    s.component ? row.file === s.file && row.component === s.component : row.group === s.group,
  )
export const reset = (j: Journal, rows: Shot[], label: string, whole = false) => {
  const ids = new Set(rows.map((s) => s.id))
  const relevant = Object.entries(j.snapshot().entries).filter(
    ([id, e]) => content(e.review) && (whole || ids.has(id)),
  )
  const count = relevant.reduce((n, [, e]) => n + e.review.notes.length, 0)
  if (
    !confirm(
      "Réinitialiser " +
        label +
        " ?\n" +
        String(relevant.length) +
        (relevant.length === 1 ? " vue · " : " vues · ") +
        String(count) +
        (count === 1 ? " commentaire. " : " commentaires. ") +
        "Cette opération peut être annulée.",
    )
  )
    return
  j.act(whole ? { kind: "resetAll" } : { kind: "reset", ids: rows.map((r) => r.id) })
}
