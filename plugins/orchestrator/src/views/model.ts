import { trackerSourceKey, type TrackerTicket } from "@chatgpt-mod/sdk"

import { meta, unmet } from "../project/catalog.ts"
import {
  canDelegate,
  type Board,
  type TicketProgress,
  type TicketState,
  type TrackingView,
} from "../tracking/board.ts"
import { isDelimiterRow, tableCells } from "./markdown-table.ts"

export interface BoardProps {
  readonly board: Board
}

export interface PanelProps extends BoardProps {
  readonly view: TrackingView
}

export interface Item {
  readonly ticket: TrackerTicket
  readonly progress: TicketProgress
}

export const sourceKey = ({ projectId, source }: TrackingView) =>
  JSON.stringify([projectId, trackerSourceKey(source)])

export const itemsFor = (
  { tickets, progress, library }: TrackingView,
  archived = false,
): Item[] => {
  const byId = new Map(progress.map((entry) => [entry.id, entry]))
  for (const row of library?.history ?? []) {
    if (
      row.progress.state === "done" &&
      !byId.has(row.progress.id) &&
      tickets.some((t) => t.id === row.progress.id && t.version === row.progress.ticketVersion)
    )
      byId.set(row.progress.id, row.progress)
  }
  return tickets
    .filter(
      (ticket) => (library ? (meta(library.book, ticket.id)?.hidden ?? false) : false) === archived,
    )
    .map((ticket) => ({
      ticket,
      progress: byId.get(ticket.id) ?? {
        id: ticket.id,
        state: ticket.state === "closed" ? "done" : "ready",
        phase: "",
        detail: "",
        agent: null,
        history: [],
        steps: [],
      },
    }))
}

export const stateLabel: Record<TicketState, string> = {
  ready: "En attente",
  active: "En cours",
  waiting: "Décision requise",
  blocked: "Bloqué",
  paused: "En pause",
  done: "Terminé",
  cancelled: "Arrêté",
}

/** What a waiting ticket expects from the person: an answer, a specification review or another decision. */
export const waitingKind = (progress: Pick<TicketProgress, "state" | "questions" | "phase">) => {
  if (progress.state !== "waiting") return
  if ((progress.questions?.length ?? 0) > 0) return "question"
  return progress.phase === "Spécification" ? "specification" : "decision"
}

const waitingLabels = {
  question: "Question en attente",
  specification: "Spécification à valider",
  decision: stateLabel.waiting,
} as const

/** Status of a ticket. A waiting ticket names what it waits for. */
export const progressLabel = (
  progress: Pick<TicketProgress, "state" | "questions" | "phase">,
  state: TicketState = progress.state,
) => {
  const kind = state === "waiting" ? waitingKind({ ...progress, state }) : undefined
  return kind === undefined ? stateLabel[state] : waitingLabels[kind]
}

export const ticketNumber = (id: string) => {
  if (/^[a-f0-9]{32}$/u.test(id)) return "#" + id.slice(0, 8)
  return id.startsWith("#") ? id : "#" + id
}

const identifier = /^(?:[a-f\d]{32,64}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/iu

export const ticketLabel = ({ id, title }: TrackerTicket) =>
  identifier.test(id) ? title : ticketNumber(id) + " " + title

export const ticketRef = (ticket: TrackerTicket) =>
  identifier.test(ticket.id) ? ticket.title : ticketNumber(ticket.id)

const roles: Readonly<Record<string, string>> = {
  Spécification: "Analyste",
  Développement: "Développeur",
  Tests: "Testeur",
  Revue: "Relecteur",
}

export const agentName = ({ agent, agentId, phase }: TicketProgress) => {
  if (agent === null) return null
  if (agent === agentId || identifier.test(agent)) return roles[phase] ?? "Sous-agent"
  return agent
}

/** A short excerpt for the conversation and the activity column. Full evidence stays in the inspector. */
export const preview = (raw: string) => {
  const lines = raw
    .split("\n")
    .filter((line) => !isDelimiterRow(line))
    .map((line) => line.trim().replace(/^[-*+] +/u, ""))
    .map((line) => (line.startsWith("|") ? tableCells(line).join(" · ") : line))
    .filter((line) => line !== "" && !/^#{1,6} +/u.test(line))
  const text = lines
    .slice(0, 2)
    .join(" ")
    .replaceAll(/`([^`]+)`|\*\*([^*]+)\*\*/gu, "$1$2")
  if (text.length <= 260) return text + (lines.length > 2 ? " …" : "")
  const end = text.slice(0, 260)
  const sentence = Math.max(end.lastIndexOf(". "), end.lastIndexOf("! "), end.lastIndexOf("? "))
  if (sentence >= end.length / 2) return end.slice(0, sentence + 1) + " …"
  return end.slice(0, Math.max(end.lastIndexOf(" "), 210)).trimEnd() + "…"
}

export const matches = ({ ticket, progress }: Item, query: string) =>
  query.trim() === "" ||
  [
    ticket.id,
    ticketNumber(ticket.id),
    ticket.title,
    progress.agent,
    progress.agentId,
    agentName(progress),
    progress.phase,
    progress.detail,
  ]
    .join(" ")
    .toLocaleLowerCase("fr")
    .includes(query.trim().toLocaleLowerCase("fr"))

export const blockReason = (view: TrackingView, id: string) => {
  const lib = view.library
  if (!lib) return ""
  if (lib.book.pending) return "Vérifiez la sauvegarde en attente dans Détails du projet."
  if (meta(lib.book, id)?.hidden === true) return "Ce ticket a été retiré du suivi."
  const deps = unmet(
    {
      ...lib,
      history: [...lib.history, ...view.progress.map((progress) => ({ progress, chatId: "" }))],
    },
    view.tickets,
    id,
  )
  if (deps.length === 0) return ""
  const titles = deps.map(
    (key) => view.tickets.find((t) => t.id === key)?.title ?? "ticket indisponible",
  )
  return "Bloqué par " + titles.join(", ")
}

export const canStart = ({ ticket, progress }: Item) =>
  ticket.state === "open" &&
  ticket.version !== "" &&
  progress.state === "ready" &&
  progress.steps.length === 0

export const executionBlock = ({ protectedSession }: TrackingView) => {
  if (canDelegate(protectedSession)) return ""
  const reason = protectedSession?.reason.trim() ?? ""
  return reason === "" ? "La protection du parent n’est pas confirmée." : reason
}

export const countLabel = (n: number, singular: string, plural: string) =>
  String(n) + " " + (n > 1 ? plural : singular)
