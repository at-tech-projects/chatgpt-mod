import {
  type AgentScope,
  type AgentJob,
  type AgentWorktrees,
  defineStore,
  lastPublicTurnMessage,
  openAgentJobs,
  type openAgentEvidence,
  openStorage,
  requestWorktreeAccess,
  sessionAtRest,
  type Sessions,
  trackerSourceKey,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { explain } from "../batch/store.ts"
import type { State, dataSource } from "../tracking/data.ts"
import type { Location } from "../tracking/tracking.ts"

const report = Schema.Struct({
  id: Schema.NonEmptyString,
  question: Schema.NonEmptyString,
  agent: Schema.NullOr(Schema.NonEmptyString),
  result: Schema.NullOr(Schema.String),
})
export type Investigation = typeof report.Type
type Services = {
  trees: AgentWorktrees
  evidence: Effect.Success<ReturnType<typeof openAgentEvidence>>
}
const unconfirmed = "Exploration non confirmée. Vérifiez le suivi avant de continuer."
const storageFor = (source: string) => defineStore("exploration/" + source, 1, report)
const check = (sessions: Sessions["Service"], scope: AgentScope, launch: boolean) =>
  Effect.gen(function* () {
    const { chatId, projectId } = scope
    const root = yield* sessions.read(chatId)
    const guard = yield* sessions.protection(chatId)
    if (
      root.id !== chatId ||
      root.parentThreadId !== null ||
      (root.projectId ?? root.cwd) !== projectId ||
      guard.status !== "guarded" ||
      guard.chatId !== chatId
    )
      return yield* Effect.fail("Contrôle local non confirmé.")
    if (launch && !sessionAtRest(root.status))
      return yield* Effect.fail("Attendez la fin du tour principal.")
  })

const prompt = (question: string) =>
  [
    "Exploration préalable en lecture seule. Recherche dans le projet les éléments utiles, les contraintes, les risques et les inconnues.",
    "Ne modifie rien. Aucun accès réseau, aucune délégation. Cite les fichiers consultés et tes limites. Réponds en texte concis.",
    "Question de la personne",
    question,
  ].join("\n")

const access = (trees: AgentWorktrees, scope: AgentScope) =>
  Effect.gen(function* () {
    if (yield* trees.available) return
    const reply = yield* requestWorktreeAccess(scope.projectId, scope.chatId)
    if (reply !== "Available" || !(yield* trees.available))
      return yield* Effect.fail("Exploration annulée ou accès au dépôt indisponible.")
  })

const context = (
  scope: AgentScope,
  state: State,
  services: Services,
  sessions: Sessions["Service"],
) =>
  Effect.gen(function* () {
    const jobs = yield* openAgentJobs(scope)
    const db = yield* openStorage(scope)
    const source = trackerSourceKey(state.view.get().source)
    const store = storageFor(source)
    const read = db.read(store)
    const guard = (launch: boolean) =>
      Effect.gen(function* () {
        if (source !== trackerSourceKey(state.view.get().source))
          return yield* Effect.fail(unconfirmed)
        yield* check(sessions, scope, launch)
      })
    const save = (value: Investigation, revision: number) =>
      db.compareAndSet(store, revision, value).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            state.patch({ investigation: value })
          }),
        ),
      )
    const coordination = () => {
      const model = state.view.get().coordination ?? null
      return model === null ? {} : { coordinationModel: model }
    }
    return { scope, source, jobs, guard, save, read, coordination, ...services }
  })
type Context = Effect.Success<ReturnType<typeof context>>

const start = (
  { read, save, source, scope, guard, jobs, trees, coordination }: Context,
  question: string,
) =>
  Effect.gen(function* () {
    const snapshot = yield* read
    if (snapshot.value?.result === null || !question.trim()) return yield* Effect.fail(unconfirmed)
    yield* guard(true)
    yield* access(trees, scope)
    yield* guard(true)
    const id = "explore/" + source + "/" + String(snapshot.revision + 1)
    const intent = { id, question, agent: null, result: null }
    const revision = yield* save(intent, snapshot.revision)
    const spawn = yield* Effect.result(jobs.spawnAgent(id, coordination()))
    if (spawn._tag === "Failure") {
      const issue = spawn.failure
      if (issue._tag === "AgentJobError" && issue.reason === "SpawnRefused")
        yield* save({ ...intent, result: "Agent refusé par Codex." }, revision)
      return yield* issue
    }
    const agent = spawn.success.id
    yield* save({ ...intent, agent }, revision)
    yield* guard(true)
    yield* trees.acquire(agent, id)
    yield* guard(true)
    yield* jobs.dispatch(id, agent, prompt(question), { readOnly: true, worktree: true })
  })

const isOurJob = (job: AgentJob, scope: AgentScope, agent: string) =>
  job.readOnly === true && job.parentId === scope.chatId && job.agentId === agent
const finalText = (job: AgentJob, evidence: Services["evidence"]) =>
  Effect.gen(function* () {
    if (job.status !== "completed") return "Exploration interrompue."
    const message = lastPublicTurnMessage(yield* evidence.result(job))?.text.trim()
    return message ?? "Exploration sans résultat."
  })
const collect = (ctx: Context, state: State, interrupt: boolean) =>
  Effect.gen(function* () {
    const { read, save, guard, jobs, trees, evidence, scope } = ctx
    const { value, revision } = yield* read
    state.patch({ investigation: value ?? null })
    if (value?.result !== null) return
    if (value.agent === null) return yield* Effect.fail(unconfirmed)
    yield* guard(false)
    const { id, agent } = value
    const job = yield* jobs.reconcile(id)
    if (!isOurJob(job, scope, agent)) return yield* Effect.fail(unconfirmed)
    if (job.status === "inProgress" && interrupt) yield* jobs.interrupt(id)
    if (!["completed", "failed", "interrupted"].includes(job.status)) return
    const text = yield* finalText(job, evidence)
    yield* guard(false)
    yield* save({ ...value, result: text }, revision)
    yield* trees.finish(job, id, evidence)
  })

export const investigate =
  (
    state: State,
    location: Location,
    sessions: Sessions["Service"],
    resources: () => Services | undefined,
  ) =>
  (message?: string) =>
    Effect.gen(function* () {
      const services = resources()
      const { chatId, projectId } = location
      if (chatId === null || !services || state.view.get().protectedSession?.status !== "guarded")
        return
      const ctx = yield* context({ chatId, projectId }, state, services, sessions)
      if (message !== undefined && message !== "") yield* start(ctx, message)
      yield* collect(ctx, state, message === "")
    }).pipe(
      Effect.mapError(explain),
      Effect.catch((messageText) => {
        // A missed exploration receipt must not suppress ticket reconciliation.
        if (message !== undefined) return Effect.fail(messageText)
        return Effect.sync(() => {
          state.patch({ error: "Exploration · " + messageText })
        })
      }),
    )

export const explorationControl =
  (
    state: State,
    validate: ReturnType<typeof dataSource>["check"],
    exploration: ReturnType<typeof investigate>,
  ) =>
  (text: string) => {
    state.run(validate.pipe(Effect.andThen(exploration(text))))
  }
