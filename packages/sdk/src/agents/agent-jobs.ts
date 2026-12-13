import { Effect, Schema } from "effect"
import { useMemo } from "react"

import { defineStore, openStorage, type StorageClient, useStorage } from "../persistence/storage.ts"
import { useService } from "../react/react-services.tsx"
import { findSessionTurn, provisional } from "../sessions/active-turn.ts"
import { Sessions, type SessionTurn, type SessionTurnOptions } from "../sessions/sessions.ts"
import { spawnAgent } from "./agent-provision.ts"
import { type AgentScope, Id, issue, matchesAgent, readyPair, verifyAgent } from "./agent-scope.ts"

export { AgentJobError, type AgentScope } from "./agent-scope.ts"

export const AgentJob = Schema.Struct({
  id: Id,
  parentId: Id,
  agentId: Id,
  turnId: Schema.NullOr(Id),
  readOnly: Schema.optionalKey(Schema.Literal(true)),
  status: Schema.Literals([
    "dispatching",
    "inProgress",
    "interrupting",
    "completed",
    "interrupted",
    "failed",
  ]),
})
export type AgentJob = typeof AgentJob.Type

export const jobStore = (id: string) => defineStore(`agent-job/${id}`, 1, AgentJob)
const terminal = (job: AgentJob) =>
  job.status === "completed" || job.status === "interrupted" || job.status === "failed"

/** Explicitly reload a stored child. Never dispatch a turn or retry an uncertain resume. */
export const resumeAgent = (
  server: Sessions["Service"],
  { chatId, projectId }: AgentScope,
  agentId: string,
  storage?: StorageClient,
) =>
  Effect.gen(function* () {
    const scope = { chatId, projectId }
    const check = Effect.gen(function* () {
      const { parent, agent, cwd } = yield* verifyAgent(server, scope, agentId, storage)
      if (parent.parentThreadId !== null) return yield* issue("WrongScope")
      if (parent.status.type !== "idle" || agent.ephemeral) return yield* issue("Unavailable")
      return { agent, cwd }
    })
    const { agent: before, cwd } = yield* check
    if (before.status.type !== "notLoaded" || before.canAcceptDirectInput === false)
      return yield* issue("Unavailable")
    const { thread } = yield* server
      .resume(agentId, { excludeTurns: true })
      .pipe(Effect.mapError(() => issue("Unconfirmed")))
    if (
      !matchesAgent(scope, agentId, thread, cwd) ||
      thread.sessionId !== before.sessionId ||
      thread.cwd !== before.cwd
    )
      return yield* issue("WrongScope")
    const { agent: after } = yield* check
    if (after.cwd !== before.cwd || after.sessionId !== before.sessionId)
      return yield* issue("WrongScope")
    if (after.status.type !== "idle" || after.canAcceptDirectInput !== true)
      return yield* issue("Unavailable")
    return after
  })

const running = (
  server: Sessions["Service"],
  scope: AgentScope,
  storage: StorageClient,
  id: string,
) =>
  Effect.gen(function* () {
    const { value: job, revision } = yield* storage.read(jobStore(id))
    if (job === undefined || job.id !== id || job.parentId !== scope.chatId)
      return yield* issue("WrongScope")
    if (job.turnId === null) return yield* issue("Unconfirmed")
    if (job.status !== "inProgress") return yield* issue("NotRunning")
    const { agent } = yield* verifyAgent(server, scope, job.agentId, storage)
    return { agent, job, revision, turnId: job.turnId }
  })

const bind = (server: Sessions["Service"], storage: StorageClient, scope: AgentScope) => {
  const read = (id: string) => storage.read(jobStore(id)).pipe(Effect.map(({ value }) => value))
  const finish = (id: string, agentId: string, turn: SessionTurn) =>
    Effect.gen(function* () {
      const { value: job, revision } = yield* storage.read(jobStore(id))
      if (
        job === undefined ||
        job.parentId !== scope.chatId ||
        job.id !== id ||
        job.agentId !== agentId ||
        job.turnId !== turn.id
      )
        return yield* issue("WrongScope")
      if (terminal(job) || turn.status === "inProgress") return job
      const next = { ...job, status: turn.status }
      yield* storage.compareAndSet(jobStore(id), revision, next)
      return next
    })
  return {
    read,
    ...commands(server, storage, scope),
    /** Read this assignment only. A different or more recent turn is never substituted. */
    inspect: (id: string, agentId: string) =>
      Effect.gen(function* () {
        const { job, turnId } = yield* running(server, scope, storage, id)
        if (job.agentId !== agentId) return yield* issue("WrongScope")
        const turn = yield* findSessionTurn(server, agentId, turnId)
        if (!turn || turn.itemsView !== "full") return yield* issue("Unconfirmed")
        return turn
      }),
    /** Match a server notification by both agent and turn, including after a window reload. */
    observe: finish,
    reconcile: (id: string) =>
      Effect.gen(function* () {
        const job = yield* read(id)
        if (job === undefined || job.id !== id || job.parentId !== scope.chatId)
          return yield* issue("WrongScope")
        if (job.turnId === null) return yield* issue("Unconfirmed")
        if (terminal(job)) return job
        const { agent } = yield* verifyAgent(server, scope, job.agentId, storage)
        const turn = yield* findSessionTurn(server, job.agentId, job.turnId)
        const active = agent.status.type === "active"
        if (turn === null) return active ? job : yield* issue("Unconfirmed")
        if (provisional(turn, active)) return job
        return yield* finish(id, job.agentId, turn)
      }),
  }
}

type DispatchOptions = SessionTurnOptions & {
  readonly worktree?: boolean
  /** Require a server-enforced read-only turn on the child's assigned worktree. */
  readonly readOnly?: boolean
}

const prepare = (
  server: Sessions["Service"],
  storage: StorageClient,
  scope: AgentScope,
  { agentId, readOnly }: AgentJob,
  text: string,
  options?: DispatchOptions,
) =>
  Effect.gen(function* () {
    const { parent, agent, lease } = yield* verifyAgent(server, scope, agentId, storage)
    if (!readyPair(parent, agent)) return yield* issue("Unavailable")
    const { worktree, ...turnOptions } = options ?? {}
    if (worktree !== true)
      return () => server.startTurn(agentId, text, options === undefined ? undefined : turnOptions)
    const start = readOnly === true ? server.startReadOnlyWorktreeTurn : server.startWorktreeTurn
    if (!start || !lease?.binding) return yield* issue("Unavailable")
    return () =>
      start(
        { ...scope, _tag: "Preflight", plugin: storage.plugin, agentId, key: lease.key },
        text,
        turnOptions,
      )
  })

const replay = (job: AgentJob, claim: AgentJob) => {
  if (
    job.id !== claim.id ||
    job.parentId !== claim.parentId ||
    job.agentId !== claim.agentId ||
    job.readOnly !== claim.readOnly
  )
    return Effect.fail(issue("WrongScope"))
  return job.turnId === null ? Effect.fail(issue("Unconfirmed")) : Effect.succeed(job)
}

const commands = (server: Sessions["Service"], storage: StorageClient, scope: AgentScope) => ({
  /** A durable claim precedes the request. An ambiguous timeout never retries silently. */
  spawnAgent: (requestId: string, options?: { readonly retryRefused?: boolean }) =>
    spawnAgent(server, storage, scope, requestId, options?.retryRefused === true),
  resumeAgent: (agentId: string) => resumeAgent(server, scope, agentId, storage),
  dispatch: (id: string, agentId: string, text: string, options?: DispatchOptions) =>
    Effect.gen(function* () {
      const { readOnly = false, ...settings } = options ?? {}
      if (!Schema.is(Id)(id) || !text.trim() || !Schema.is(Schema.Boolean)(readOnly))
        return yield* issue("InvalidInput")
      if (readOnly && settings.worktree !== true) return yield* issue("InvalidInput")
      const claim: AgentJob = {
        id,
        parentId: scope.chatId,
        agentId,
        ...(readOnly && { readOnly }),
        turnId: null,
        status: "dispatching",
      }
      const store = jobStore(id)
      const { value } = yield* storage.read(store)
      if (value) return yield* replay(value, claim)
      const args = options === undefined ? undefined : settings
      const send = yield* prepare(server, storage, scope, claim, text, args)
      const revision = yield* storage.compareAndSet(store, 0, claim)
      const turn = yield* send().pipe(Effect.mapError(() => issue("Unconfirmed")))
      const job = { ...claim, turnId: turn.id, status: turn.status }
      yield* storage.compareAndSet(store, revision, job)
      return job
    }),
  steer: (id: string, text: string) =>
    Effect.gen(function* () {
      const { agent, turnId } = yield* running(server, scope, storage, id)
      if (agent.canAcceptDirectInput !== true) return yield* issue("Unavailable")
      if (!text.trim()) return yield* issue("InvalidInput")
      return yield* server.steerTurn(agent.id, turnId, text)
    }),
  interrupt: (id: string) =>
    Effect.gen(function* () {
      const { agent, job, turnId, revision } = yield* running(server, scope, storage, id)
      const next: AgentJob = { ...job, status: "interrupting" }
      yield* storage.compareAndSet(jobStore(id), revision, next)
      yield* server
        .interruptTurn(agent.id, turnId)
        .pipe(Effect.mapError(() => issue("Unconfirmed")))
      return next
    }),
})

/** Captures the plugin, project and parent chat once. No inference from the active tab. */
export const openAgentJobs = (scope: AgentScope) =>
  Effect.gen(function* () {
    const server = yield* Sessions
    const storage = yield* openStorage(scope)
    return bind(server, storage, { ...scope })
  })

export const useAgentJobs = ({ chatId, projectId }: AgentScope) => {
  const sessions = useService(Sessions)
  const storage = useStorage({ chatId, projectId })
  return useMemo(
    () => bind(sessions, storage, { chatId, projectId }),
    [sessions, storage, chatId, projectId],
  )
}
