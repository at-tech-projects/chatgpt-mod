import {
  type AgentJobError,
  type SessionError,
  type SessionThread,
  type SessionTurn,
  type SessionWorkflowError,
  type StorageError,
  type WorkflowError,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { active, currentTask, type Run } from "../../src/batch/workflow.ts"
import { fresh, type openPilot } from "./jobs.ts"

type Problem =
  | string
  | AgentJobError
  | SessionError
  | SessionWorkflowError
  | StorageError
  | WorkflowError
type Pilot = Effect.Success<ReturnType<typeof openPilot>>
export type Launch = (work: Effect.Effect<void>) => void

const jobErrors: Record<AgentJobError["reason"], string> = {
  SpawnRefused: "Codex a refusé la création de l’agent.",
  DispatchFailed: "Le fournisseur du modèle a refusé la demande d’agent.",
  Unconfirmed: "Tour non confirmé. Aucun renvoi automatique.",
  WrongScope: "Vérifiez la conversation parente, son projet et l’enfant lié.",
  Unavailable: "La conversation doit être au repos et l’enfant doit accepter les demandes.",
  NotRunning: "Aucun tour actif confirmé. Actualisez le journal.",
  InvalidInput: "La demande de délégation est invalide.",
}

export const explain = (error: Problem) => {
  if (typeof error === "string") return error
  switch (error._tag) {
    case "AgentJobError":
      return jobErrors[error.reason]
    case "SessionError":
      return "Session indisponible · " + error.reason
    case "SessionWorkflowError":
      return "Lecture de l’objectif indisponible."
    case "StorageError":
      return error.code === "Conflict"
        ? "Journal modifié ailleurs. Actualisez avant de continuer."
        : "Stockage indisponible · " + error.code
    case "WorkflowError":
      return "Transition refusée · " + error.code
  }
}

interface View {
  readonly run?: Run
  readonly children: readonly SessionThread[]
  readonly busy: boolean
  readonly error: string
}

const readOptions = (api: Pilot, run: Run) =>
  Effect.gen(function* () {
    const children = currentTask(run)?.status === "pending" ? yield* api.children : []
    return { run, children, error: "" }
  })

const update = (api: Pilot, work: Effect.Effect<Run, Problem>) =>
  Effect.gen(function* () {
    const result = yield* Effect.result(work.pipe(Effect.flatMap((run) => readOptions(api, run))))
    if (result._tag === "Success") return result.success
    // A write or dispatch may have succeeded before its acknowledgment was lost.
    const snapshot = yield* Effect.result(api.load)
    const error = explain(result.failure)
    if (snapshot._tag === "Failure") return { error, children: [] }
    return { run: snapshot.success, error, children: [] }
  })

export const controller = (api: Pilot, launch: Launch) => {
  const view = writable<View>({ busy: false, error: "", children: [] })
  const pending: Array<{ agent: string; turn: SessionTurn }> = []
  let recipient: string | undefined
  const perform = (work: Effect.Effect<Run, Problem>, agentId?: string) => {
    if (view.get().busy) return
    recipient = agentId
    view.set({ ...view.get(), busy: true, error: "" })
    launch(
      Effect.gen(function* () {
        const next = yield* update(api, work)
        view.set({ ...next, busy: false })
        for (const event of pending.splice(0)) observe(event.agent, event.turn)
      }),
    )
  }
  const observe = (agent: string, turn: SessionTurn) => {
    const { run, busy } = view.get()
    if (busy) {
      if (recipient === agent || (run !== undefined && active(run)?.assignee === agent))
        pending.push({ agent, turn })
      return
    }
    if (run !== undefined && active(run)?.assignee === agent) perform(api.sync(run, turn))
  }
  const refresh = () => {
    perform(api.load.pipe(Effect.flatMap((run) => api.sync(run))))
  }
  return {
    view,
    refresh,
    observe,
    perform,
    api,
    launch,
    reset: (run: Run) => {
      perform(fresh(run))
    },
    resume: (run: Run) => {
      perform(
        Effect.gen(function* () {
          yield* api.children
          const checked = yield* api.sync(run)
          return yield* api.commit(checked, { type: "resume" })
        }),
      )
    },
  }
}

export type Controller = ReturnType<typeof controller>
