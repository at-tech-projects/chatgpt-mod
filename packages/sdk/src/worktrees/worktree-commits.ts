import { Effect, Equal, Schema, Semaphore } from "effect"

import { type AgentScope, verifyAgent } from "../agents/agent-scope.ts"
import type { StorageClient } from "../persistence/storage.ts"
import type { Sessions, SessionThread } from "../sessions/sessions.ts"
import { leases } from "./agent-workspace.ts"
import {
  type WorktreeCommitPreview,
  type WorktreeCommitReceipt,
  WorktreeReply,
  type Worktrees,
} from "./worktrees.ts"

const refused = (reason: string) => Effect.fail("Worktree · " + reason)

const confirmed = (reply: WorktreeReply, turnId: string) =>
  Effect.gen(function* () {
    if (!Schema.is(WorktreeReply)(reply)) return yield* refused("Unconfirmed")
    if (reply._tag === "Error") return yield* refused(reply.code)
    if (reply._tag !== "Ready" || reply.commit === undefined) return yield* refused("Unconfirmed")
    const { commit } = reply
    if (commit === null) return
    if (
      commit.turnId !== turnId ||
      (commit.revision ?? commit.base) !== reply.head ||
      new Set(commit.paths.map((path) => path.toLowerCase())).size !== commit.paths.length
    )
      return yield* refused("Unconfirmed")
    return commit
  })

const atRest = (agent: SessionThread) =>
  agent.status.type === "idle" || (agent.status.type === "notLoaded" && !agent.ephemeral)

const folder = (path: string) =>
  /^[a-z]:[\\/]/iu.test(path) ? path.replaceAll("\\", "/").replace(/\/+$/u, "").toLowerCase() : path

const completed = (sessions: Sessions["Service"], agentId: string, turnId: string) =>
  Effect.gen(function* () {
    const { data } = yield* sessions.listTurns(agentId, {
      sortDirection: "desc",
      limit: 1,
      itemsView: "full",
    })
    if (data.length !== 1 || data[0]?.id !== turnId || data[0].status !== "completed")
      return yield* refused("Unconfirmed")
  })

const bindingFor = (
  scope: AgentScope,
  sessions: Sessions["Service"],
  storage: StorageClient,
  agentId: string,
  key: string,
  turnId: string,
) =>
  Effect.gen(function* () {
    const { parent, agent, lease } = yield* verifyAgent(sessions, scope, agentId, storage)
    if (lease?.key !== key || !lease.binding || folder(lease.binding.cwd) === folder(parent.cwd))
      return yield* refused("Conflict")
    if (!atRest(agent)) return yield* refused("Conflict")
    yield* completed(sessions, agentId, turnId)
    const current = yield* verifyAgent(sessions, scope, agentId, undefined, lease.binding.cwd)
    const { value = [] } = yield* storage.read(leases)
    const matches = value.filter((item) => item.agentId === agentId || item.key === key)
    if (
      !atRest(current.agent) ||
      current.agent.sessionId !== agent.sessionId ||
      current.parent.cwd !== parent.cwd ||
      matches.length !== 1 ||
      !Equal.equals(matches[0], lease)
    )
      return yield* refused("Conflict")
    return lease.binding
  }).pipe(
    Effect.mapError((error) => (typeof error === "string" ? error : "Worktree · Unconfirmed")),
  )

const actions = (
  scope: AgentScope,
  plugin: string,
  sessions: Sessions["Service"],
  storage: StorageClient,
  host: Worktrees["Service"]["execute"],
  mutex: Semaphore.Semaphore,
) => {
  const target = (agentId: string, key: string, turnId: string) => ({
    ...scope,
    plugin,
    agentId,
    key,
    turnId,
  })
  const send = (agentId: string, key: string, turnId: string, fingerprint?: string) =>
    Effect.gen(function* () {
      const { base, cwd, branch } = yield* bindingFor(
        scope,
        sessions,
        storage,
        agentId,
        key,
        turnId,
      )
      const input = { ...target(agentId, key, turnId), base }
      const reply = yield* host(
        fingerprint === undefined
          ? { ...input, _tag: "PreviewCommit" }
          : { ...input, _tag: "Commit", fingerprint },
      )
      const saved = yield* confirmed(reply, turnId)
      if (
        !saved ||
        saved.base !== base ||
        reply._tag !== "Ready" ||
        reply.cwd !== cwd ||
        reply.branch !== branch
      )
        return yield* refused("Unconfirmed")
      return saved
    }).pipe(Semaphore.withPermit(mutex))
  const lookup = (agentId: string, key: string, turnId: string) =>
    host({ ...target(agentId, key, turnId), _tag: "CommitReceipt" }).pipe(
      Effect.flatMap((reply) => confirmed(reply, turnId)),
      Semaphore.withPermit(mutex),
    )
  return { send, lookup }
}

export const worktreeCommits = (...args: Parameters<typeof actions>) => {
  const { send, lookup } = actions(...args)
  return {
    previewCommit: (
      agentId: string,
      key: string,
      turnId: string,
    ): Effect.Effect<WorktreeCommitPreview, string> =>
      Effect.gen(function* () {
        const { base, paths, fingerprint, revision } = yield* send(agentId, key, turnId)
        if (revision !== null) return yield* refused("Unconfirmed")
        return { base, paths, fingerprint }
      }),
    commit: (
      agentId: string,
      key: string,
      turnId: string,
      fingerprint: string,
    ): Effect.Effect<WorktreeCommitReceipt, string> =>
      Effect.gen(function* () {
        const saved = yield* send(agentId, key, turnId, fingerprint)
        if (saved.fingerprint !== fingerprint) return yield* refused("Unconfirmed")
        return yield* receipt(saved)
      }),
    commitReceipt: (
      agentId: string,
      key: string,
      turnId: string,
    ): Effect.Effect<WorktreeCommitReceipt | undefined, string> =>
      Effect.gen(function* () {
        const saved = yield* lookup(agentId, key, turnId)
        return saved ? yield* receipt(saved) : undefined
      }),
  }
}

const receipt = ({
  revision,
  base,
  paths,
  fingerprint,
}: WorktreeCommitPreview & { readonly revision: string | null }) =>
  revision === null || revision === base
    ? refused("Unconfirmed")
    : Effect.succeed({ base, revision, paths, fingerprint })
