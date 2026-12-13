import {
  availableAgents,
  rootAgentScope,
  openAgentJobs,
  openStorage,
  Sessions,
  SessionWorkflow,
  defineStore,
  type StorageClient,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { assign, type Resources, stop, steer, sync } from "../../src/agent/jobs.ts"
import {
  Entry,
  restore,
  entry,
  advance,
  currentTask,
  eligible,
  type Run,
  type Action,
} from "../../src/batch/workflow.ts"

const journal = defineStore("journal", 1, Schema.Array(Entry))

const load = (storage: StorageClient) =>
  Effect.gen(function* () {
    const { revision, value = [] } = yield* storage.read(journal)
    return yield* restore(revision, value.slice(0, -1), value.at(-1))
  })

export const fresh = (run: Run) => restore(run.revision, [...run.history, entry(run)])

// Persist a result and its proof together so a reload can never expose half a decision.
const save = (storage: StorageClient, run: Run, ...actions: readonly Action[]) =>
  Effect.gen(function* () {
    const next = yield* advance(run, actions)
    const value = [...run.history, entry(next)]
    const revision = yield* storage.compareAndSet(journal, run.revision, value)
    return { ...next, revision }
  })

export const openPilot = (chatId: string) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const scope = yield* rootAgentScope(sessions, chatId)
    yield* sessions.requireDelegation(chatId)
    const jobs = yield* openAgentJobs(scope)
    const storage = yield* openStorage(scope)
    const workflow = (yield* SessionWorkflow).forChat(chatId)
    const goal = Effect.suspend(workflow.goal.read).pipe(
      Effect.flatMap((value) =>
        value?.threadId === chatId && value.objective.trim() !== ""
          ? Effect.succeed(value.objective)
          : Effect.fail("Aucun objectif dans cette conversation."),
      ),
    )
    const commit = (run: Run, ...actions: readonly Action[]) => save(storage, run, ...actions)
    const resources = { sessions, jobs, scope, commit }
    const snapshot = load(storage)
    return {
      goal,
      commit,
      children: availableAgents(sessions, scope, { includeUnloaded: true }),
      reloadAgent: reloadAgent(jobs, snapshot),
      load: snapshot,
      steer: (run: Run, text: string) =>
        Effect.gen(function* () {
          const latest = yield* checkRevision(snapshot, run)
          yield* steer(resources, latest, text)
          return latest
        }),
      dispatch: dispatch(resources),
      sync: sync(resources),
      stop: stop(resources),
    }
  })

const checkRevision = (snapshot: ReturnType<typeof load>, run: Run) =>
  Effect.gen(function* () {
    const latest = yield* snapshot
    if (latest.revision !== run.revision)
      return yield* Effect.fail("Journal modifié ailleurs. Actualisez avant de continuer.")
    return latest
  })

const reloadAgent =
  (jobs: Resources["jobs"], snapshot: ReturnType<typeof load>) => (run: Run, agentId: string) =>
    Effect.gen(function* () {
      yield* checkRevision(snapshot, run)
      const task = currentTask(run)
      if (task?.status !== "pending" || !eligible(run, task, agentId))
        return yield* Effect.fail("Cet enfant ne peut pas recevoir la tâche.")
      yield* jobs
        .resumeAgent(agentId)
        .pipe(
          Effect.mapError((error) =>
            error._tag === "AgentJobError" && error.reason === "Unconfirmed"
              ? "Rechargement non confirmé. Actualisez avant de réessayer."
              : error,
          ),
        )
      return run
    })

const dispatch = (resources: Resources) => (run: Run, agentId: string) =>
  Effect.gen(function* () {
    const task = currentTask(run)
    const list = yield* availableAgents(resources.sessions, resources.scope)
    if (
      task?.status !== "pending" ||
      !eligible(run, task, agentId) ||
      !list.some((item) => item.id === agentId)
    )
      return yield* Effect.fail("Cet enfant ne peut pas recevoir la tâche.")
    return yield* assign(resources, run, task, agentId)
  })
