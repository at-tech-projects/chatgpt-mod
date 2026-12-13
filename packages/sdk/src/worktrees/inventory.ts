import { PluginContext } from "@chatgpt-mod/runtime"
import { Effect, Equal } from "effect"

import { openStorage } from "../persistence/storage.ts"
import { Sessions } from "../sessions/sessions.ts"
import { leases, type Lease } from "./agent-workspace.ts"
import { Worktrees, type WorktreeReply } from "./worktrees.ts"

export interface ProjectCheckout {
  readonly chatId: string
  readonly lease: Lease
  readonly state: "active" | "inspect" | "retained" | "ready"
  readonly reason: string
}

const problem = (result: WorktreeReply) => (result._tag === "Error" ? result.code : "Unconfirmed")
const inspect = (projectId: string, chatId: string, lease: Lease) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const plugin = (yield* PluginContext).id
    const host = yield* Worktrees
    const { binding, agentId, key } = lease
    const row = (state: ProjectCheckout["state"], reason = ""): ProjectCheckout => ({
      chatId,
      lease,
      state,
      reason,
    })
    if (!binding) return row("inspect", "Unconfirmed")
    const result = yield* host.execute({
      plugin,
      projectId,
      chatId,
      agentId,
      key,
      _tag: "Preflight",
    })
    if (result._tag !== "Ready") return row("inspect", problem(result))
    if (result.cwd !== binding.cwd || result.branch !== binding.branch)
      return row("inspect", "Conflict")
    const thread = yield* Effect.result(sessions.read(agentId))
    if (thread._tag === "Failure") return row("inspect", "Unconfirmed")
    const agent = thread.success
    if (agent.id !== agentId || agent.parentThreadId !== chatId || agent.cwd !== binding.cwd)
      return row("inspect", "Conflict")
    if (agent.status.type === "active") return row("active")
    if (agent.status.type !== "notLoaded") return row("retained")
    // A missing session alone is never permission. Only a durable, already requested
    // release (confirmed deletion or archival) can be retried.
    return lease.deleting ? row("ready") : row("retained")
  })

export const projectWorktrees = (projectId: string, chatIds: readonly string[]) => {
  const scope = new Set(chatIds)
  const list = Effect.forEach([...scope], (chatId) =>
    Effect.gen(function* () {
      const db = yield* openStorage({ projectId, chatId })
      const { value = [] } = yield* db.read(leases)
      return yield* Effect.forEach(value, (item) => inspect(projectId, chatId, item))
    }),
  ).pipe(
    Effect.map((groups) => groups.flat()),
    Effect.mapError((e) => e.code),
  )
  const retry = (expected: ProjectCheckout) =>
    Effect.gen(function* () {
      if (!scope.has(expected.chatId) || expected.state !== "ready")
        return yield* Effect.fail("Conflict")
      const { chatId, lease } = expected
      const db = yield* openStorage({ projectId, chatId })
      const { value = [], revision } = yield* db.read(leases)
      const current = value.find((item) => item.agentId === lease.agentId)
      if (current?.deleting !== true || !Equal.equals(current, lease))
        return yield* Effect.fail("Conflict")
      const verified = yield* inspect(projectId, chatId, current)
      if (verified.state !== "ready") return yield* Effect.fail(verified.reason || "Conflict")
      const plugin = (yield* PluginContext).id
      const host = yield* Worktrees
      const { agentId, key } = current
      const claim = yield* db.compareAndSet(leases, revision, value)
      const result = yield* host.execute({
        _tag: "Release",
        plugin,
        projectId,
        chatId,
        agentId,
        key,
      })
      if (result._tag !== "Released") return yield* Effect.fail(problem(result))
      yield* db.compareAndSet(
        leases,
        claim,
        value.filter((item) => item !== current),
      )
    }).pipe(Effect.mapError((e) => (typeof e === "string" ? e : e.code)))
  return { list, retry }
}
