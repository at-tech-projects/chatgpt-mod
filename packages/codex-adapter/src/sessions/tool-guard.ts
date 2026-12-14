import {
  type AppServer,
  type GuardedTarget,
  type GuardedSessionOptions,
  SessionError,
  type Sessions,
  type SessionThread,
  type Worktrees,
  WorktreeRequest,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import { provisionAgent } from "./coordination-dispatch.ts"
import * as coordination from "./coordination-models.ts"
import { ChooseChannel } from "./dispatch-channel.ts"
import {
  blocked,
  canOpen,
  failed,
  guarded,
  installed,
  matchesOpen,
  matchesParent,
  opened,
  recheck,
  refused,
} from "./guard-checks.ts"
import { type GuardScope, type LocalGuard, sessionFlags, worktreePolicy } from "./guard-config.ts"
import { guardableRoot, managedWorktree, unchangedRoot } from "./protection.ts"
import { Empty } from "./protocol.ts"
import { recycleParent } from "./recycle.ts"

type Service = Sessions["Service"]
type Host = Worktrees["Service"]

const COORDINATION = "Coordination des agents"

const nameParent = (server: AppServer["Service"], threadId: string, name: string) =>
  server
    .request("thread/name/set", { threadId, name })
    .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Empty)))

const openParent =
  (server: AppServer["Service"], guard: LocalGuard, read: Service["read"], resume: boolean) =>
  (id: string, settings?: GuardedSessionOptions) =>
    Effect.gen(function* () {
      const source = yield* read(id)
      if (!canOpen(source, resume)) return blocked(id)
      const choice = yield* Effect.result(coordination.coordinationModels(server, source.model))
      if (!resume && choice._tag === "Failure") return blocked(id, choice.failure.message)
      if (!unchangedRoot(source, yield* read(id))) return blocked(id)
      const options = sessionFlags(
        guard,
        choice._tag === "Success" ? choice.success.child : undefined,
        settings,
      )
      const raw = resume
        ? yield* server.request("thread/resume", { ...options, threadId: id, excludeTurns: true })
        : yield* server.request("thread/start", {
            ...options,
            cwd: source.cwd,
            model: source.model,
          })
      const { thread } = yield* opened(raw)
      if (!matchesOpen(source, thread, resume)) return blocked(id)
      const parent = yield* read(thread.id)
      if (!matchesParent(parent, source) || !(yield* installed(server, guard, parent)))
        return blocked(id)
      if (!resume) {
        yield* nameParent(server, parent.id, COORDINATION)
        if (!(yield* recheck(server, guard, read, parent))) return blocked(id)
      }
      return guarded(parent.id, choice)
    }).pipe(Effect.mapError(failed))

/** The same dedicated parent as openParent, started in a project folder without a source chat. */
const openTarget =
  (server: AppServer["Service"], guard: LocalGuard, read: Service["read"]) =>
  (target: GuardedTarget, settings?: GuardedSessionOptions) =>
    Effect.gen(function* () {
      if (!guard.localFolder.test(target.cwd) || managedWorktree.test(target.cwd))
        return yield* refused("Ce dossier ne peut pas accueillir une session encadrée.")
      const choice = yield* Effect.result(coordination.coordinationModels(server, target.model))
      if (choice._tag === "Failure") return yield* refused(choice.failure.message)
      const raw = yield* server.request("thread/start", {
        ...sessionFlags(guard, choice.success.child, settings),
        cwd: target.cwd,
        model: target.model,
      })
      const { thread } = yield* opened(raw)
      if (
        !guardableRoot(thread) ||
        !guard.sameFolder(thread.cwd, target.cwd) ||
        thread.turns.length > 0
      )
        return yield* refused()
      const parent = yield* read(thread.id)
      if (
        !canOpen(parent, false) ||
        parent.cwd !== thread.cwd ||
        !(yield* installed(server, guard, parent))
      )
        return yield* refused()
      yield* nameParent(server, parent.id, target.name ?? COORDINATION)
      if (!(yield* recheck(server, guard, read, parent))) return yield* refused()
      return guarded(parent.id, choice)
    }).pipe(Effect.mapError((error) => (error instanceof SessionError ? error : failed())))

const ready = (parent: SessionThread, agent: SessionThread, cwd: string) =>
  canOpen(parent, false) &&
  agent.status.type === "idle" &&
  agent.parentThreadId === parent.id &&
  agent.forkedFromId === null &&
  (agent.attachedToThreadId === undefined || agent.attachedToThreadId === null) &&
  agent.canAcceptDirectInput === true &&
  agent.id !== parent.id &&
  agent.cwd === cwd &&
  parent.cwd !== cwd

const validTarget = (value: unknown) =>
  Schema.is(WorktreeRequest)(value) && value._tag === "Preflight"

const worktreeTurn =
  (
    server: AppServer["Service"],
    guard: LocalGuard,
    read: Service["read"],
    host: Host,
    send: coordination.Send,
  ) =>
  (readOnly: boolean): NonNullable<Service["startWorktreeTurn"]> =>
  (target, text, options) =>
    Effect.gen(function* () {
      if (!validTarget(target)) return yield* failed()
      const { chatId, agentId } = target
      const checkout = yield* host.execute(target)
      if (checkout._tag !== "Ready" || !managedWorktree.test(checkout.cwd)) return yield* failed()
      const parent = yield* read(chatId)
      const agent = yield* read(agentId)
      if (
        !ready(parent, agent, checkout.cwd) ||
        !(yield* installed(server, guard, agent)) ||
        !(yield* installed(server, guard, parent))
      )
        return yield* failed()
      const settings =
        options?.model === undefined &&
        options?.collaborationMode === undefined &&
        parent.model !== null
          ? { ...options, model: parent.model }
          : options
      return yield* send(agentId, text, settings, worktreePolicy(agent.cwd, readOnly))
    })

export const toolGuard = (
  server: AppServer["Service"],
  read: Service["read"],
  { worktrees: host, guard, saved }: GuardScope,
  send: coordination.Send,
) => {
  const protection: Service["protection"] = (id) =>
    Effect.gen(function* () {
      const t = yield* read(id)
      if (
        !guardableRoot(t) ||
        t.status.type === "notLoaded" ||
        !(yield* installed(server, guard, t))
      )
        return blocked(id)
      // A failed provider turn leaves systemError. The root still accepts work and keeps its hook.
      const receipt = saved ? yield* Effect.option(saved(id)) : Option.none()
      const memory = Option.getOrUndefined(receipt)
      const choice = yield* Effect.result(
        coordination.coordinationModels(server, t.model, memory?.coordination),
      )
      // Same channel as the next request: the remembered one, otherwise the provider's.
      const channel =
        memory?.channel ?? (yield* Effect.flatMap(ChooseChannel, (rule) => rule(server, t)))
      return (yield* recheck(server, guard, read, t))
        ? guarded(id, choice, channel === "instructions" ? channel : undefined)
        : blocked(id)
    }).pipe(Effect.orElseSucceed(() => blocked(id)))

  const start = worktreeTurn(server, guard, read, host, send)
  const verify = (parent: SessionThread) =>
    canOpen(parent, false)
      ? recheck(server, guard, read, parent).pipe(Effect.orElseSucceed(() => false))
      : Effect.succeed(false)
  return {
    discussion: coordination.guardedDiscussion(server, read, verify),
    provision: provisionAgent(server, read, send, verify, saved),
    operations: {
      protection,
      createGuarded: openParent(server, guard, read, false),
      createGuardedAt: openTarget(server, guard, read),
      resumeGuarded: openParent(server, guard, read, true),
      ...(saved && { recycleGuarded: recycleParent(server, guard, read, saved) }),
      listCoordinationModels: coordination.listCoordinationModels(server),
      startWorktreeTurn: start(false),
      startReadOnlyWorktreeTurn: start(true),
    },
  }
}
