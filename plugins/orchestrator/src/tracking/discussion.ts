import { openTracker, Sessions, trackerSourceKey } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { opaqueReference } from "../progress/proof.ts"
import { meta, projectReader, unmet } from "../project/catalog.ts"
import type { Board, TicketProgress, TrackingView } from "./board.ts"
import { projectPreferences } from "./preferences.ts"

type Boards = ReadonlyMap<string, { readonly board: Board }>
type Snapshot = Pick<
  TrackingView,
  "projectId" | "source" | "tickets" | "selected" | "more" | "library"
>

const ticketLimit = 12

const stage = (item: TicketProgress) => {
  switch (item.state) {
    case "done":
      return "terminé, tests réussis et revue validée, sans fusion"
    case "waiting":
      return item.questions
        ? "réponse attendue dans Suivi, ouvrir la question de l’agent"
        : "spécification à valider ou à corriger"
    case "active":
      return item.phase + " en cours"
    case "ready":
      return "en attente"
    case "paused":
      return "en pause"
    case "cancelled":
      return "arrêté"
    case "blocked":
      return "blocage en " + item.phase + ", consulter le suivi"
  }
}

const describeTicket = (id: string, title: string, selected: string | null) => {
  const number = opaqueReference.test(id) ? "" : "#" + id
  const label = id === selected ? "(sélection)" : ""
  return [number, label, JSON.stringify(title.slice(0, 120))].filter(Boolean).join(" ")
}

const describeProgress = (
  { tickets, library }: { tickets: TrackingView["tickets"]; library: TrackingView["library"] },
  id: string,
  runs: TicketProgress[],
) => {
  if (!library) return runs.map(stage).join(", ")
  const deps = unmet(library, tickets, id)
  if (deps.length > 0)
    return (
      "bloqué par " +
      deps
        .map((dep) => tickets.find((t) => t.id === dep)?.title ?? "un prérequis à vérifier")
        .join(", ")
    )
  const recorded = library.history
    .filter((row) => row.progress.id === id)
    .map((row) => row.progress)
  return [...new Set((runs.length > 0 ? runs : recorded).map(stage))].join(", ")
}

// Only send titles and workflow states. Descriptions, proofs and agent transcripts stay out.
const snapshot = (
  boards: Boards,
  { projectId, source, tickets, selected, more, library }: Snapshot,
) => {
  const progress = [...boards.values()].flatMap(({ board }) => {
    const view = board.view.get()
    return view.projectId === projectId &&
      trackerSourceKey(view.source) === trackerSourceKey(source)
      ? view.progress
      : []
  })
  const shown = tickets.filter((t) => !library || meta(library.book, t.id)?.hidden !== true)
  const rows = shown.map(({ id, title, state }) => {
    const runs = progress.filter((item) => item.id === id)
    const stages = describeProgress({ tickets, library }, id, runs)
    const priority =
      id === selected
        ? 2
        : Number(runs.some((run) => run.state !== "done" && run.state !== "cancelled"))
    const status = stages || (state === "closed" ? "fermé" : "ouvert")
    return {
      priority,
      text: describeTicket(id, title, selected) + " · " + status,
    }
  })
  const visible = rows.toSorted((a, b) => b.priority - a.priority).slice(0, ticketLimit)
  return [
    more || tickets.length > ticketLimit ? "Liste partielle." : "",
    shown.length === 0 ? "Aucun ticket chargé." : "",
    ...visible.map((row) => row.text),
  ]
    .filter(Boolean)
    .join("\n")
}

const guidance = [
  "Pour une question de suivi, réponds simplement sans proposer de ticket.",
  "Pour une idée floue, pose une seule question concrète à la fois avec des options et leurs conséquences.",
  "Si le besoin est clair, propose un titre, un périmètre et un exemple vérifiable. Indique comment relire la fiche dans Suivi › Affiner un besoin.",
  "Sépare les décisions, questions ouvertes et idées différées. Si plusieurs résultats sont vérifiables séparément, propose spontanément un découpage motivé, un titre par puce, et explique les prérequis. La personne peut garder un seul ticket.",
  "La personne relit et confirme dans l’interface. Ne crée, ne modifie et ne lance rien.",
].join(" ")

const prompt = (text: string, context: string) =>
  `${text}\n\n${guidance}\n\nSuivi du projet\n${context}`

const firstPage = (projectId: string, selected: string | null) =>
  Effect.gen(function* () {
    const { source } = yield* (yield* projectPreferences(projectId)).read
    const client = yield* openTracker(projectId, source)
    const page = yield* client.list(null)
    const library = yield* (yield* projectReader(projectId)).read(source)
    return {
      projectId,
      source,
      tickets: page.tickets,
      library,
      more: page.nextCursor !== null,
      selected,
    }
  })

export const discuss = (
  boards: Boards,
  chatId: string,
  text: string,
  selected: string | null = null,
) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const root = yield* sessions.read(chatId)
    if (root.id !== chatId || root.parentThreadId !== null || root.status.type !== "idle")
      return yield* Effect.fail("Session indisponible.")
    const page = yield* Effect.result(firstPage(root.projectId ?? root.cwd, selected))
    const context = page._tag === "Success" ? snapshot(boards, page.success) : "Suivi indisponible."
    const check = yield* sessions.protection(chatId)
    if (check.status !== "guarded" || check.chatId !== chatId)
      return yield* Effect.fail("Contrôle local non confirmé.")
    if (!sessions.startGuardedDiscussion) return yield* Effect.fail("Discussion indisponible.")
    return yield* sessions.startGuardedDiscussion(chatId, prompt(text, context))
  })

export const followUp = (boards: Boards, chatId: string | null, text: string) => {
  if (chatId === null) return text
  const view = boards.get(chatId)?.board.view.get()
  if (view?.protectedSession?.chatId !== chatId || view.protectedSession.status !== "guarded")
    return text
  return prompt(
    text,
    view.error || view.busy
      ? "Suivi indisponible ou en cours de mise à jour."
      : snapshot(boards, view),
  )
}
