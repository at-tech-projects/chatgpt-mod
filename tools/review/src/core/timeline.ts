import { Schema } from "effect"

import { Entry, type Review, type Save } from "../model.ts"

export type Entries = Record<string, Entry>
const Changes = Schema.Record(Schema.String, Entry)
const Step = Schema.Struct({
  label: Schema.String,
  typing: Schema.optional(Schema.String),
  changes: Changes,
})
export const Timeline = Schema.Struct({
  version: Schema.Literal(1),
  base: Changes,
  steps: Schema.Array(Step),
  cursor: Schema.Natural,
})
export type Timeline = typeof Timeline.Type
export const blank = (base: Entries = {}): Timeline => ({ version: 1, base, steps: [], cursor: 0 })
const normalize = (review: Review): Review => {
  if (review.excluded === undefined || (review.excluded && content(review))) return review
  return { decision: review.decision, notes: review.notes }
}
const normalizedEntry = (entry: Entry) => {
  const review = normalize(entry.review)
  return review === entry.review ? entry : { ...entry, review }
}
export const entries = (doc: Timeline) => {
  const result = { ...doc.base }
  for (const step of doc.steps.slice(0, doc.cursor)) Object.assign(result, step.changes)
  for (const [id, entry] of Object.entries(result)) result[id] = normalizedEntry(entry)
  return result
}
export const history = (doc: Timeline, id: string) =>
  [doc.base, ...doc.steps.map((s) => s.changes)]
    .flatMap((rows) => rows[id] ?? [])
    .map(normalizedEntry)
    .toReversed()
export const content = (review: Review) => review.decision !== "pending" || review.notes.length > 0

const push = (
  doc: Timeline,
  label: string,
  changes: Entries,
  merge = false,
  typing?: string,
): Timeline => {
  if (Object.keys(changes).length === 0) return doc
  const steps = doc.steps.slice(0, doc.cursor - (merge ? 1 : 0))
  return { ...doc, steps: [...steps, { label, changes, typing }], cursor: steps.length + 1 }
}
const typingKey = (a: Entry | undefined, b: Entry) => {
  if (!a || a.hash !== b.hash) return
  if (a.review.notes.length !== b.review.notes.length) return
  const changed = b.review.notes.findIndex((n, i) => n.body !== a.review.notes[i]?.body)
  const before = a.review.notes[changed]
  if (!before) return
  const after = b.review.notes[changed]
  if (!after) return
  const notes = b.review.notes.with(changed, { ...after, body: before.body })
  return JSON.stringify({ ...b.review, notes }) === JSON.stringify(a.review) ? after.id : undefined
}
const unchanged = (prior: Entry | undefined, hash: string, review: Review) =>
  prior === undefined
    ? !content(review)
    : prior.hash === hash && JSON.stringify(prior.review) === JSON.stringify(review)

export const edit = (doc: Timeline, s: Save, revision: number, time: string) => {
  const review = normalize(s.review)
  const prior = entries(doc)[s.id]
  if (unchanged(prior, s.hash, review)) return doc
  const row = { hash: s.hash, revision, time, review }
  if (s.restore) return push(doc, "Restauration", { [s.id]: row })
  const last = doc.steps.at(-1)
  const previous = last?.changes[s.id]
  const typing = typingKey(prior, row)
  const merge =
    doc.cursor === doc.steps.length &&
    typing !== undefined &&
    last?.typing === typing &&
    previous !== undefined &&
    Date.parse(time) - Date.parse(previous.time) <= 1200
  if (merge && unchanged(entries(move(doc, -1))[s.id], s.hash, review)) {
    return { ...doc, steps: doc.steps.slice(0, -1), cursor: doc.cursor - 1 }
  }
  return push(doc, typing === undefined ? "Modification" : "Saisie", { [s.id]: row }, merge, typing)
}
export const batch = (
  doc: Timeline,
  ids: readonly string[] | null,
  operation: "reset" | "exclude" | "include",
  revision: number,
  time: string,
) => {
  const changes: Entries = {}
  const selected = ids === null ? null : new Set(ids)
  for (const [id, item] of Object.entries(entries(doc))) {
    if (selected && !selected.has(id)) continue
    if (!content(item.review)) continue
    const excluded = operation === "exclude"
    if (operation !== "reset" && (item.review.excluded === true) === excluded) continue
    const review: Review =
      operation === "reset" ? { notes: [], decision: "pending" } : { ...item.review, excluded }
    changes[id] = { ...item, time, revision, review }
  }
  return push(doc, operation === "reset" ? "Réinitialisation" : "Sélection d’export", changes)
}
export const move = (doc: Timeline, by: 1 | -1) => {
  const cursor = doc.cursor + by
  return cursor < 0 || cursor > doc.steps.length ? doc : { ...doc, cursor }
}
