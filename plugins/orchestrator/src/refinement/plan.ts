import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Equal } from "effect"

import { blank, meta, type Links, running } from "../project/catalog.ts"
import type { TrackingView } from "../tracking/board.ts"
import type { Part, RefinementState } from "./state.ts"

export const remaining = (p: Part) => p.selected && p.createdId === null
export const parentTicket = (state: RefinementState, view: TrackingView) =>
  view.tickets.find(
    (t) =>
      t.id === state.target?.id &&
      t.version === state.target.version &&
      t.state === "open" &&
      view.library !== undefined &&
      meta(view.library.book, t.id)?.hidden !== true,
  )

export const engaged = (view: TrackingView, id: string) =>
  (view.library !== undefined && running(view.library, id)) ||
  view.progress.some((p) => p.id === id && !["done", "cancelled"].includes(p.state))

// Only backward prerequisites can be selected. Skipping a row never redirects a dependency.
export const planError = (state: RefinementState) => {
  if (state.pendingTitle !== null || state.parts.some((p) => p.pending))
    return "Vérifiez l’écriture en attente avant de continuer."
  for (const [i, p] of state.parts.entries()) {
    if (!remaining(p)) continue
    if (p.unresolved !== undefined && p.unresolved !== "")
      return "Vérifiez les prérequis non reconnus avant de créer la sélection."
    if (!p.title.trim() || !p.body.trim() || p.body.length > 65536)
      return "Vérifiez le titre et la description de chaque résultat retenu."
    if (p.depends.some((n) => n >= i || state.parts[n]?.selected !== true))
      return "Sélectionnez aussi le prérequis ou retirez la dépendance."
  }
  return ""
}

export const linksFor = (state: RefinementState, i: number): Links => {
  const prior = state.parts[i]?.depends.flatMap((n) => state.parts[n]?.createdId ?? []) ?? []
  // A previously skipped row can be created later, before the original group in display order.
  const anchor = state.parts.find(
    (p) => p.createdId !== null && p.confirmedLinks?.related.length === 0,
  )?.createdId
  return {
    ...blank,
    parent: state.target?.id ?? null,
    related: !state.target && anchor !== undefined && anchor !== null ? [anchor] : [],
    dependencies: [...new Set(prior)],
  }
}

export const matchesPart = (
  state: RefinementState,
  index: number,
  ticket: TrackerTicket,
  view: TrackingView,
) => {
  const p = state.parts[index]
  const row = view.library && meta(view.library.book, ticket.id)
  return (
    p !== undefined &&
    p.title.trim() === ticket.title &&
    p.body === ticket.body &&
    row?.hidden !== true &&
    ticket.state === "open" &&
    !state.parts.some((item) => item.createdId === ticket.id) &&
    Equal.equals(row?.links ?? blank, linksFor(state, index))
  )
}
