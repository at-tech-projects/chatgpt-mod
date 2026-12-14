import { Effect, Equal } from "effect"

import type { StorageClient } from "../persistence/storage.ts"
import { provisional } from "../sessions/active-turn.ts"
import type { Sessions } from "../sessions/sessions.ts"
import { handoff, type openAgentEvidence } from "./agent-evidence.ts"
import { type AgentJob, jobStore } from "./agent-jobs.ts"
import { type AgentScope, verifyAgent } from "./agent-scope.ts"

type Client = Effect.Success<ReturnType<typeof openAgentEvidence>>
type Evidence = Pick<Client, "result" | "retire"> & Partial<Pick<Client, typeof handoff>>
export type Handoff = (
  job: AgentJob,
  key: string,
  evidence: Evidence,
) => Effect.Effect<void, string>

const refused = Effect.fail("Worktree · Unconfirmed")
const terminal = (job: AgentJob) =>
  job.turnId !== null &&
  (job.status === "completed" || job.status === "interrupted" || job.status === "failed")

// An idle child can still have a second dispatch whose acknowledgement was lost.
const exclusive = (storage: StorageClient, job: AgentJob) =>
  Effect.gen(function* () {
    const prefix = jobStore("").key
    const previous: AgentJob[] = []
    let page = yield* storage.list({ after: prefix, limit: 100 })
    for (;;) {
      for (const key of page.keys) {
        if (!key.startsWith(prefix)) return previous
        const id = key.slice(prefix.length)
        if (id === job.id) continue
        const { value } = yield* storage.read(jobStore(id))
        if (value?.id !== id) return yield* refused
        if (value.agentId !== job.agentId) continue
        if (value.parentId !== job.parentId || !terminal(value) || value.turnId === job.turnId)
          return yield* refused
        previous.push(value)
      }
      if (page.nextCursor === null) return previous
      page = yield* storage.list({ after: page.nextCursor, limit: 100 })
    }
  })

const latestTurn = (sessions: Sessions["Service"], job: AgentJob) =>
  Effect.gen(function* () {
    const { data } = yield* sessions.listTurns(job.agentId, {
      sortDirection: "desc",
      limit: 1,
      itemsView: "full",
    })
    const latest = data[0]
    if (latest?.id !== job.turnId || latest.status !== job.status) return yield* refused
    if (
      job.status !== "completed" &&
      (latest.itemsView !== "full" ||
        provisional(latest, false) ||
        data.slice(1).some((other) => other.id === latest.id || other.status === "inProgress"))
    )
      return yield* refused
    return latest
  })

const assignment = (
  scope: AgentScope,
  sessions: Sessions["Service"],
  storage: StorageClient,
  job: AgentJob,
  key: string,
) =>
  Effect.gen(function* () {
    const saved = yield* storage.read(jobStore(job.id))
    if (!Equal.equals(saved.value, job)) return yield* refused
    const { agent, lease } = yield* verifyAgent(sessions, scope, job.agentId, storage)
    // A turn failed by the provider leaves systemError: nothing runs, but only a failed job
    // explains it. Any other job with that status stays uncertain.
    const rest =
      job.status === "failed" ? ["idle", "notLoaded", "systemError"] : ["idle", "notLoaded"]
    if (!lease?.binding || lease.key !== key || !rest.includes(agent.status.type))
      return yield* refused
    return { lease, sessionId: agent.sessionId }
  })

// One directly assigned child. A chat id supplied by a caller is never sufficient.
export const archiveWorker = (
  scope: AgentScope,
  sessions: Sessions["Service"],
  storage: StorageClient,
  job: AgentJob,
  key: string,
  evidence: Evidence,
) =>
  Effect.gen(function* () {
    if (!terminal(job) || job.parentId !== scope.chatId) return yield* refused
    const check = assignment(scope, sessions, storage, job, key)
    const worker = yield* check
    if (job.status === "completed") {
      yield* evidence.result(job)
      yield* latestTurn(sessions, job)
      yield* sessions.archive(job.agentId)
      yield* evidence.retire(job)
    } else {
      const client = evidence[handoff]
      if (
        !client ||
        client.plugin !== storage.plugin ||
        client.chatId !== scope.chatId ||
        client.projectId !== scope.projectId
      )
        return yield* refused
      const previous = yield* exclusive(storage, job)
      const turn = yield* latestTurn(sessions, job)
      const retire = yield* client.reserve(job, turn)
      if (
        !Equal.equals(yield* check, worker) ||
        !Equal.equals(yield* latestTurn(sessions, job), turn)
      )
        return yield* refused
      yield* sessions.archive(job.agentId)
      yield* retire()
      if (!Equal.equals(previous, yield* exclusive(storage, job))) return yield* refused
    }
    return worker.lease
  }).pipe(Effect.mapError(() => "Archivage de l’agent non confirmé. Copie conservée."))
