import {
  openAgentEvidence,
  openAgentWorktrees,
  requestWorktreeAccess,
  worktreesAvailable,
  type Sessions,
  type TrackerTicket,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { sameAttempt, type Target, targetOf } from "../agent/target.ts"
import { openBatch } from "../batch/batch.ts"
import { stale } from "../batch/store.ts"
import { explorationControl, investigate } from "../refinement/investigation.ts"
import { approvalKey, canDelegate, type TicketAction, type TicketProgress } from "./board.ts"
import type { dataSource, State } from "./data.ts"
import type { Location } from "./tracking.ts"

type Batch = Effect.Success<ReturnType<typeof openBatch>>

const accessError = {
  Cancelled: "Accès au dépôt annulé. Vous pouvez réessayer quand vous le souhaitez.",
  NotRepository: "Ouvrez une session à la racine d’un dépôt Git avec un premier commit.",
  Conflict:
    "L’accès au dépôt n’a pas pu être confirmé. Vérifiez le dossier du projet, puis réessayez.",
  Unavailable: "Accès au dépôt indisponible. Vérifiez le projet et la session, puis réessayez.",
}
const unprotected = "Lancement bloqué. La protection de la session n’est pas confirmée."

const guard = (state: State, location: Location, sessions: Sessions["Service"]) => {
  let authorized = false
  const authorize = () => {
    authorized = true
  }
  const { patch } = state
  const { chatId } = location
  const protection = Effect.gen(function* () {
    if (chatId === null) return false
    const available = yield* worktreesAvailable(location.projectId, chatId)
    patch({ worktreesAvailable: available })
    const result = yield* Effect.result(sessions.protection(chatId))
    const status =
      result._tag === "Success" && result.success.chatId === chatId ? result.success : null
    if (canDelegate(status) && !authorized) {
      patch({
        protectedSession: {
          status: "blocked",
          chatId,
          reason: "Réservation de délégation indisponible.",
        },
      })
      return false
    }
    patch({ protectedSession: status })
    return available && canDelegate(status)
  })
  return { protection, authorize, isAuthorized: () => authorized }
}

// Only an explicit launch on one unfinished ticket can restore access to an existing run.
const checkSelection = (
  batch: Batch,
  tickets: readonly TrackerTicket[],
  previous: TicketProgress | undefined,
) =>
  Effect.gen(function* () {
    if (tickets.some((ticket) => ticket.state !== "open" || ticket.version === ""))
      return yield* Effect.fail(stale)
    const rows = yield* batch.read
    if (!previous) {
      if (tickets.some((ticket) => rows.some((row) => row.id === ticket.id)))
        return yield* Effect.fail(stale)
      return
    }
    const current = rows.find((row) => row.id === previous.id)
    if (
      tickets.length !== 1 ||
      !current ||
      current.revision !== previous.revision ||
      current.ticketVersion !== tickets[0]?.version ||
      current.state === "done" ||
      current.state === "cancelled" ||
      current.stopping === true
    )
      return yield* Effect.fail(stale)
  })

const idleRoot = (sessions: Sessions["Service"], chatId: string | null, view: State["view"]) =>
  Effect.gen(function* () {
    if (chatId === null || view.get().protectedSession?.status !== "guarded") return
    const thread = yield* sessions.read(chatId).pipe(Effect.mapError(() => unprotected))
    if (thread.id !== chatId || thread.parentThreadId !== null)
      return yield* Effect.fail(unprotected)
    if (thread.status.type !== "idle")
      return yield* Effect.fail(
        "Attendez la fin de la réponse dans la session principale, puis relancez le ticket.",
      )
  })

const actionAccess = (
  { view }: State,
  { chatId, projectId }: Location,
  data: ReturnType<typeof dataSource>,
  protection: ReturnType<typeof guard>["protection"],
  sessions: Sessions["Service"],
) => {
  const available = protection.pipe(
    Effect.filterOrFail(
      () => canDelegate(view.get().protectedSession),
      () => unprotected,
    ),
  )
  const requireIdle = idleRoot(sessions, chatId, view)
  const confirm = Effect.gen(function* () {
    // The tracker can take time. Recheck both permissions immediately before prompting.
    if (yield* available) return
    if (chatId === null) return yield* Effect.fail(unprotected)
    const reply = yield* requestWorktreeAccess(projectId, chatId)
    if (reply !== "Available") return yield* Effect.fail(accessError[reply])
    if (!(yield* available)) return yield* Effect.fail(accessError.Unavailable)
  })
  return (
    kind: TicketAction,
    batch: Batch,
    tickets: readonly TrackerTicket[],
    previous: TicketProgress | undefined,
  ) =>
    Effect.gen(function* () {
      const ready = yield* available
      if (kind === "start") yield* requireIdle
      if (ready && (kind !== "start" || !previous)) return
      if (kind !== "start")
        return yield* Effect.fail("Rétablissez l’accès au dépôt pour continuer.")
      const validate = yield* data.validation
      const selection = checkSelection(batch, tickets, previous)
      yield* selection
      yield* validate(tickets)
      yield* confirm
      yield* requireIdle
      yield* selection
      // New tickets are checked again by batch.start before writing to the journal.
      if (previous) yield* validate(tickets)
    })
}

type Command = [
  ids: readonly string[],
  kind: TicketAction,
  note?: string,
  missionId?: string,
  target?: Target,
]

const perform = (
  { view, progress }: State,
  batch: Batch | undefined,
  access: ReturnType<typeof actionAccess>,
  [ids, kind, note, missionId, target]: Command,
) => {
  const snapshot = view.get()
  // Keep the requested order. The journal starts the tickets in this order.
  const tickets = ids.flatMap((id) => snapshot.tickets.filter((item) => item.id === id))
  const [first] = tickets
  const previous = snapshot.progress.find((item) => item.id === first?.id)
  const parent = snapshot.protectedSession?.chatId
  const currentTarget =
    first && parent !== undefined ? targetOf(snapshot, parent, first.id, missionId) : undefined
  const wrongAssignment =
    (kind === "steer" || kind === "answer" || kind === "discuss") &&
    (target === undefined || !sameAttempt(currentTarget, target))
  const invalidTarget = kind !== "start" && (previous?.revision === undefined || wrongAssignment)
  return Effect.gen(function* () {
    if (!batch) return yield* Effect.fail("Actualisez le suivi avant de continuer.")
    if (!first || tickets.length !== ids.length) return yield* Effect.fail("Sélection invalide.")
    if (invalidTarget) return yield* Effect.fail(stale)
    yield* access(kind, batch, tickets, previous)
    const command =
      kind === "start"
        ? previous
          ? batch.reconcile
          : batch.start(tickets, (ticket) =>
              snapshot.approvals?.get(approvalKey(snapshot.source, ticket)),
            )
        : batch.act(first, kind, note, previous?.revision, missionId, target)
    const result = yield* Effect.result(command)
    progress(yield* batch.read)
    if (result._tag === "Failure") return yield* Effect.fail(result.failure)
  })
}

const openResources = (
  state: State,
  scope: { chatId: string; projectId: string },
  released: () => void,
) =>
  Effect.gen(function* () {
    const evidence = yield* openAgentEvidence(scope)
    const trees = yield* openAgentWorktrees(
      scope,
      (error) => {
        state.patch({ error: "Worktree conservé. Vérifiez les fichiers de l’agent. " + error })
      },
      released,
    )
    return { evidence, trees, onAssigned: state.progress }
  })

export const monitor = (
  state: State,
  location: Location,
  sessions: Sessions["Service"],
  data: ReturnType<typeof dataSource>,
) => {
  let resources: Parameters<typeof openBatch>[3] | undefined
  let batch: Batch | undefined
  let key = ""
  const { protection, authorize, isAuthorized } = guard(state, location, sessions)
  const access = actionAccess(state, location, data, protection, sessions)
  const { chatId } = location
  const { view, progress } = state
  const current = () => (isAuthorized() ? resources : undefined)
  const exploration = investigate(state, location, sessions, current)
  const connect = Effect.gen(function* () {
    if (chatId === null) return
    yield* protection
    const { source, concurrency, specialists, approval } = view.get()
    const next = JSON.stringify([source, concurrency, specialists, approval, data.revision()])
    if (batch === undefined || key !== next) {
      batch = undefined
      const scope = { chatId, projectId: location.projectId }
      resources ??= yield* openResources(state, scope, () => {
        state.run(data.check.pipe(Effect.andThen(reconcile)), true)
      })
      batch = yield* openBatch(
        chatId,
        source,
        concurrency,
        { ...resources, assertTickets: yield* data.validation, bases: yield* data.bases },
        location.projectId,
        specialists,
        approval,
      )
      key = next
    }
    progress(yield* batch.read)
    if (isAuthorized()) yield* exploration()
  })
  const reconcile = Effect.gen(function* () {
    if (!batch || !isAuthorized() || !(yield* protection)) return
    if (view.get().investigation?.result === null) yield* exploration()
    yield* batch.reconcile
    progress(yield* batch.read)
  })
  const action = (...args: Command) => perform(state, batch, access, args)
  const explore = explorationControl(state, data.check, exploration)
  return { connect, reconcile, action, authorize, explore }
}
