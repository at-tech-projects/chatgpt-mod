import { trackerSourceKey, type TrackerTicket } from "@chatgpt-mod/sdk"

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

export const sourceKey = ({ project, source }: TrackingView) =>
  JSON.stringify([project, trackerSourceKey(source)])

export const itemsFor = ({ tickets, progress }: TrackingView): Item[] => {
  const byId = new Map(progress.map((entry) => [entry.id, entry]))
  return tickets.map((ticket) => ({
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
