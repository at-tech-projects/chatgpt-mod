import { meta } from "../../project/catalog.ts"
import type { TicketState, TrackingView } from "../../tracking/board.ts"
import {
  blockReason,
  countLabel,
  type Item,
  itemsFor,
  progressLabel,
  stateLabel,
  ticketLabel,
} from "../model.ts"

const priority = ["waiting", "blocked", "active", "paused", "ready", "done", "cancelled"] as const
// Questions are counted apart. A waiting ticket without a question usually has a specification to validate.
const labels: Record<TicketState, [string, string]> = {
  waiting: ["à valider", "à valider"],
  blocked: ["bloqué", "bloqués"],
  active: ["en cours", "en cours"],
  paused: ["en pause", "en pause"],
  ready: ["en attente", "en attente"],
  done: ["terminé", "terminés"],
  cancelled: ["arrêté", "arrêtés"],
}

const suggestion = (items: Item[], reply: string, multiple: boolean) => {
  const refs = new Set(Array.from(reply.matchAll(/#([\w-]+)/gu), ([, id]) => id))
  if (refs.size === 1) return items.find(({ ticket }) => refs.has(ticket.id))
  if (refs.size > 1) return
  if (!multiple) return items[0]
  if (!reply) return
  const named = items.filter(({ ticket }) => reply.includes(ticket.title))
  return named.length === 1 ? named[0] : undefined
}

const closedOnly = ({ ticket, progress }: Item) =>
  ticket.state === "closed" && progress.steps.length === 0

export const phaseLabel = (item: Item) => {
  const { progress } = item
  if (progress.stopping === true) return "Arrêt en cours"
  if (closedOnly(item)) return "Fermé"
  if (progress.state === "active" && progress.phase) return progress.phase
  return progressLabel(progress)
}

const stateOf = (view: TrackingView, { ticket, progress }: Item) => {
  if (progress.state !== "ready" || !view.library) return progress.state
  const dependencies = meta(view.library.book, ticket.id)?.links.dependencies
  if (dependencies && dependencies.length > 0 && blockReason(view, ticket.id)) return "blocked"
  return progress.state
}

export const questionsOf = ({ progress }: Item) =>
  progress.state === "waiting" && progress.stopping !== true ? (progress.questions ?? []) : []

const leadingState = (questions: number, counts: Map<TicketState, number>, closed: number) => {
  if (questions > 0) return "waiting"
  return priority.find((state) => counts.has(state)) ?? (closed > 0 ? "done" : undefined)
}

const aggregate = (view: TrackingView, items: Item[]) => {
  let closed = 0
  let questions = 0
  const counts = new Map<TicketState, number>()
  const first = new Map<TicketState, Item>()
  for (const item of items) {
    if (closedOnly(item)) {
      closed += 1
      continue
    }
    const state = stateOf(view, item)
    const pending = questionsOf(item).length
    questions += pending
    if (pending === 0) counts.set(state, (counts.get(state) ?? 0) + 1)
    if (!first.has(state) && (item.progress.steps.length > 0 || state === "blocked"))
      first.set(state, item)
  }
  const tracked = priority.find((state) => first.has(state))
  const breakdown = priority.flatMap((state) => {
    const count = counts.get(state)
    return count === undefined ? [] : [countLabel(count, ...labels[state])]
  })
  if (closed > 0) breakdown.push(countLabel(closed, "fermé", "fermés"))
  return {
    questions,
    state: leadingState(questions, counts, closed),
    fallback: tracked && first.get(tracked),
    breakdown: breakdown.join(" · "),
  }
}

const headline = (view: TrackingView, count: number) => {
  if (view.more) return countLabel(count, "ticket chargé", "tickets chargés")
  if (count > 0) return countLabel(count, "ticket", "tickets")
  return view.busy ? "Chargement des tickets…" : "Aucun ticket"
}

export const rootTickets = (view: TrackingView, reply: string) => {
  const items = itemsFor(view)
  const multiple = items.length > 1 || view.more
  const { state, fallback, breakdown, questions } = aggregate(view, items)
  // A suggestion is scoped to the reply. Never turn it into a persistent selection on render.
  const current =
    items.find(({ ticket }) => ticket.id === view.selected) ??
    suggestion(items, reply, multiple) ??
    fallback
  const single = multiple ? undefined : items[0]
  const title = single ? ticketLabel(single.ticket) : headline(view, items.length)
  const status =
    single && questions === 0
      ? state === "blocked"
        ? stateLabel.blocked
        : phaseLabel(single)
      : breakdown
  return { current, multiple, title, status, state, questions }
}
