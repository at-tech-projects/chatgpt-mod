import {
  type AgentJobError,
  defineStore,
  type SessionError,
  type StorageClient,
  type StorageError,
  trackerSourceKey,
  TrackerTicket,
  type WorkflowError,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { agentPlaces } from "./places.ts"
import {
  type Action,
  type Exchange,
  advance,
  Entry,
  entry,
  restore,
  type Run,
  type SpecialistCount,
} from "./workflow.ts"

// All sources in this chat share one CAS so two windows cannot both take the last place.
const Record = Schema.Struct({
  ...Entry.fields,
  source: Schema.NonEmptyString,
  id: Schema.NonEmptyString,
  version: Schema.NonEmptyString,
  revision: Schema.Natural,
  problem: Schema.String,
})
const journal = defineStore("batch", 1, Schema.Array(Record))

export interface Work {
  readonly source: string
  readonly id: string
  readonly version: string
  readonly problem: string
  readonly run: Run
}

export const sourceKey = trackerSourceKey

export const stale = "Ce ticket a changé. Actualisez avant de continuer."

export type Problem = AgentJobError | SessionError | StorageError | WorkflowError | string

export const explain = (error: Problem) => {
  if (typeof error === "string") return error
  switch (error._tag) {
    case "SessionError":
      return "Session indisponible · " + error.reason
    case "StorageError":
      return error.code === "Conflict" ? stale : "Journal indisponible · " + error.code
    case "WorkflowError":
      return error.code === "CorrectionLimit"
        ? "Limite de corrections atteinte."
        : "Transition refusée · " + error.code
    case "AgentJobError":
      if (error.reason === "DispatchFailed")
        return "Le fournisseur du modèle de coordination a refusé la demande d’agent, sans créer d’agent. Choisissez Reprendre pour réessayer, ou un autre Modèle de coordination dans les réglages du projet."
      if (error.reason === "SpawnRefused")
        return "Codex a refusé la création de l’agent, même après le rechargement automatique de la session. Laissez finir les missions en cours, puis choisissez Reprendre. Si le refus persiste, redémarrez Codex et reprenez la dernière session."
      return error.reason === "Unconfirmed"
        ? "Tour non confirmé. Aucun renvoi automatique."
        : "Délégation impossible · " + error.reason
  }
}

const short = (revision: string) => revision.slice(0, 7)

/** Explain a refused first checkout when reviewed prerequisites were requested. */
export const baseFailure = (bases: readonly string[]) => (error: string) => {
  if (bases.length === 0) return error
  switch (error) {
    case "Worktree · InvalidRequest":
      return "Départ depuis les prérequis refusé. Si chatgpt-mod n’est pas à jour, mettez-le à jour puis choisissez Reprendre. Sinon, une révision revue n’existe plus dans le dépôt et une fusion manuelle reste nécessaire. Fusionnez les prérequis dans la branche de départ, puis choisissez Reprendre."
    case "Worktree · Conflict":
      return "Les révisions revues des prérequis ne se combinent pas sans conflit, ou la copie de ce ticket est déjà occupée. Fusionnez les prérequis à la main dans la branche de départ, puis choisissez Reprendre."
    case "Worktree · PermissionDenied":
      return "La fusion automatique des prérequis est refusée par l’accès au projet ou par la configuration du dépôt. Fusionnez-les à la main dans la branche de départ, puis choisissez Reprendre."
    default:
      return error
  }
}

export const integrationFailure = (revision: string) => (error: string) => {
  const manual = "Fusionnez la révision " + short(revision) + " à la main si besoin."
  switch (error) {
    case "Worktree · Dirty":
      return "Intégration impossible. La copie principale contient des modifications, des fichiers non suivis ou une opération Git en cours. Rien n’a été modifié."
    case "Worktree · Conflict":
      return (
        "Avance rapide impossible. La branche de départ a reçu d’autres commits ou aucune branche n’est extraite dans la copie principale. Rien n’a été modifié. " +
        manual
      )
    case "Worktree · InvalidRequest":
      return (
        "Cette version de chatgpt-mod ne sait pas intégrer un ticket. Une fusion manuelle reste nécessaire. " +
        manual
      )
    case "Worktree · PermissionDenied":
      return (
        "Intégration refusée par l’accès au projet ou par la configuration du dépôt. Rien n’a été modifié. " +
        manual
      )
    case "Worktree · Unconfirmed":
      return "Intégration non confirmée. Vérifiez la branche de départ dans le dépôt avant toute nouvelle tentative."
    default:
      return "Intégration indisponible. Rien n’a été modifié. " + manual
  }
}

const encode = ({ run, ...work }: Work) => ({ ...work, revision: run.revision, ...entry(run) })

const decode = ({ source, id, version, problem, revision, ...saved }: typeof Record.Type) =>
  restore(revision, [], saved).pipe(
    Effect.filterOrFail(
      (run) =>
        run.specialists === undefined ||
        run.base !== undefined ||
        !run.flow.events.some((event) => event.type === "start"),
      () => "Révision du cadrage absente. Exécution bloquée.",
    ),
    Effect.map((run): Work => ({ source, id, version, problem, run })),
  )

export type Override = (ticket: TrackerTicket) => Run["approval"]
const append = (
  source: string,
  revision: number,
  records: readonly Work[],
  tickets: readonly TrackerTicket[],
  specialists: typeof SpecialistCount.Type,
  approval: NonNullable<Run["approval"]>,
  override?: Override,
) =>
  Effect.gen(function* () {
    const next = [...records]
    for (const ticket of tickets) {
      if (!Schema.is(TrackerTicket)(ticket) || ticket.state !== "open")
        return yield* Effect.fail("Le ticket doit être ouvert et identifié.")
      const { id, version, title, body } = ticket
      const previous = next.find((item) => item.source === source && item.id === id)
      if (previous !== undefined) {
        if (previous.version !== version) return yield* Effect.fail(stale)
        continue
      }
      // A durable, short surrogate for the source/ticket pair, even for 512-character tracker ids.
      const runId = ["batch", source, revision, next.length].join("/")
      const objective = [title, body].join("\n\n").trim()
      const run = yield* restore(revision, [], {
        runId,
        objective,
        events: [],
        specialists,
        structured: true,
        approval: override?.(ticket) ?? approval,
      })
      next.push({ source, id, version, problem: "", run })
    }
    return next
  })

const checkBeforeSend =
  (storage: StorageClient, source: string, check: Effect.Effect<void, string>) =>
  (run: Run): Effect.Effect<void, string> =>
    Effect.gen(function* () {
      const { value } = yield* storage.read(journal)
      const latest = value?.find((item) => item.source === source && item.runId === run.flow.runId)
      if (latest?.revision !== run.revision) return yield* Effect.fail(stale)
      yield* check
    }).pipe(Effect.mapError(explain))

type Notes = Pick<Run, "integrated" | "shelves" | "parked" | "checkpoints" | "origin">
const updateRun =
  (
    current: () => readonly Work[],
    records: () => readonly Work[],
    revision: () => number,
    write: (next: readonly Work[]) => Effect.Effect<void, StorageError | string>,
  ) =>
  (
    run: Run,
    problem: string,
    actions: readonly Action[],
    base = run.base,
    exchanges = run.exchanges,
    notes: Notes = {},
  ) =>
    Effect.gen(function* () {
      const previous = current().find((item) => item.run === run)
      if (!previous) return yield* Effect.fail(stale)
      if (
        actions.length === 0 &&
        problem === previous.problem &&
        base === run.base &&
        exchanges === run.exchanges &&
        Object.keys(notes).length === 0
      )
        return run
      const next = {
        ...(yield* advance(run, actions)),
        ...(exchanges && { exchanges }),
        ...(base !== undefined && { base }),
        ...notes,
        revision: revision() + 1,
      }
      yield* write(
        records().map((item) =>
          item === previous ? Object.assign({}, item, { problem, run: next }) : item,
        ),
      )
      return next
    })

export const loadBatch = (
  storage: StorageClient,
  source: string,
  check: Effect.Effect<void, string>,
  specialists: typeof SpecialistCount.Type = 0,
  approval: NonNullable<Run["approval"]> = "review",
) =>
  Effect.gen(function* () {
    const snapshot = yield* storage.read(journal)
    let revision = snapshot.revision
    let records: readonly Work[] = yield* Effect.forEach(snapshot.value ?? [], decode)
    const current = () => records.filter((item) => item.source === source)
    const write = (next: readonly Work[]) =>
      Effect.gen(function* () {
        yield* check
        revision = yield* storage.compareAndSet(journal, revision, next.map(encode))
        records = next
      })
    const addTickets = (tickets: readonly TrackerTicket[], override?: Override) =>
      append(source, revision + 1, records, tickets, specialists, approval, override)
    const update = updateRun(
      current,
      () => records,
      () => revision,
      write,
    )
    return {
      all: () => records,
      current,
      add: (tickets: readonly TrackerTicket[], override?: Override) =>
        Effect.gen(function* () {
          const next = yield* addTickets(tickets, override)
          if (next.length !== records.length) yield* write(next)
        }),
      dialogue: (run: Run, exchanges: readonly Exchange[]) =>
        update(run, "", [], run.base, exchanges),
      pin: (run: Run, head: string) =>
        run.base !== undefined && run.base !== head
          ? Effect.fail("La révision de référence a changé. Cadrage suspendu.")
          : update(run, "", [], head),
      commit: (run: Run, ...actions: readonly Action[]) => update(run, "", actions),
      mark: (run: Run, problem: string) => update(run, problem, []),
      /** Record an integration or saved changes on the ticket without a workflow transition. */
      note: ({ run, problem }: Work, notes: Notes) =>
        update(run, problem, [], run.base, run.exchanges, notes),
      beforeSend: checkBeforeSend(storage, source, check),
      places: agentPlaces(storage),
    }
  })

export type BatchJournal = Effect.Success<ReturnType<typeof loadBatch>>
