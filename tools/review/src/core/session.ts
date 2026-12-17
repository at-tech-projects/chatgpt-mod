import type { Action, Manage, Session, State } from "./contracts.ts"
import { batch, blank, edit, entries, move, type Timeline } from "./timeline.ts"
export type Stored = Session & { doc: Timeline; token: string }
export const publicInfo = ({ doc: _doc, token: _token, ...meta }: Stored) => meta
export const state = (row: Stored): State => ({
  session: publicInfo(row),
  entries: entries(row.doc),
  undo: row.doc.steps[row.doc.cursor - 1]?.label ?? "",
  redo: row.doc.steps[row.doc.cursor]?.label ?? "",
})
export const fresh = (
  scope: string,
  name: string,
  id: string,
  updated: string,
  doc = blank(),
): Stored => ({
  id,
  scope,
  name,
  archived: false,
  revision: 0,
  updated,
  token: "",
  doc,
})
export const apply = (doc: Timeline, op: Action, n: number, time: string) => {
  switch (op.kind) {
    case "edit":
      return edit(doc, op.save, n, time)
    case "undo":
      return move(doc, -1)
    case "redo":
      return move(doc, 1)
    case "resetAll":
      return batch(doc, null, "reset", n, time)
    case "include":
    case "exclude":
    case "reset":
      return batch(doc, op.ids, op.kind, n, time)
  }
}
const rename = (row: Stored, name: string) => (row.archived ? null : { ...row, name })
const valid = (s: string) => s.length > 0 && s.length <= 80
export const validName = (op: Manage) =>
  !["create", "rename", "duplicate"].includes(op.kind) || valid(op.name?.trim() ?? "")
export const manage = (
  row: Stored,
  op: Manage,
  others: Stored[],
  id: string,
  updated: string,
): Stored | null => {
  const name = op.name?.trim() ?? ""
  if (!validName(op)) return null
  const changed = {
    ...row,
    updated,
    revision: row.revision + 1,
    token: "",
  }
  switch (op.kind) {
    case "create":
      return fresh(row.scope, name, id, updated)
    case "duplicate":
      return fresh(
        row.scope,
        name,
        id,
        updated,
        blank(
          Object.fromEntries(
            Object.entries(entries(row.doc)).map(([view, e]) => [view, { ...e, revision: 0 }]),
          ),
        ),
      )
    case "rename":
      return rename(changed, name)
    case "restore":
      return { ...changed, archived: false }
    case "delete":
    case "archive":
      if (!others.some((s) => s.scope === row.scope && s.id !== row.id && !s.archived)) return null
      return { ...changed, archived: true }
  }
}
