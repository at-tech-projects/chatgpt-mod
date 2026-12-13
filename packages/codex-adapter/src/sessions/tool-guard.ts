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
import { Effect, type Result, Schema } from "effect"

import { coordinationModels, provisionAgent, type Send } from "./coordination-models.ts"
import { type GuardScope, type LocalGuard, sessionFlags } from "./guard-config.ts"
import { guardableRoot, managedWorktree, unchangedRoot } from "./protection.ts"
import { Empty, Thread } from "./protocol.ts"

type Service = Sessions["Service"]
type Host = Worktrees["Service"]

const list = Schema.decodeUnknownEffect(
  Schema.Struct({
    data: Schema.Tuple([
      Schema.Struct({
        cwd: Schema.String,
        hooks: Schema.Array(Schema.Unknown),
        errors: Schema.Tuple([]),
        warnings: Schema.Tuple([]),
      }),
    ]),
  }),
)
const opened = Schema.decodeUnknownEffect(
  Schema.Struct({
    thread: Thread,
    sandbox: Schema.Struct({
      type: Schema.Literal("readOnly"),
      networkAccess: Schema.Literal(false),
    }),
    approvalPolicy: Schema.Literal("never"),
  }),
)
const failed = () =>
  new SessionError({ reason: "unavailable", message: "Contrôle local non confirmé." })

const installed = (server: AppServer["Service"], guard: LocalGuard, thread: SessionThread) =>
  server.request("hooks/list", { threadId: thread.id }).pipe(
    Effect.flatMap(list),
    Effect.map(
      ({ data: [entry] }) =>
        entry.cwd === thread.cwd && entry.hooks.filter(guard.installed).length === 1,
    ),
    Effect.orElseSucceed(() => false),
  )

const blocked = (
  chatId: string,
  reason = "Contrôle local absent ou non vérifié. Ce chat garde ses permissions.",
) => ({
  chatId,
  status: "blocked" as const,
  reason,
})

// Catalog availability and the installed guard are independent, especially on cold resume.
const guarded = (chatId: string, choice: Result.Result<{ model: string }, SessionError>) => ({
  chatId,
  status: "guarded" as const,
  reason:
    choice._tag === "Failure"
      ? choice.failure.message
      : `Le parent ne peut utiliser ses outils locaux que pour créer des agents. La coordination utilise ${choice.success.model} (v1). Le travail conserve votre choix de modèle.`,
})

const canOpen = (t: SessionThread, resume: boolean) =>
  guardableRoot(t) && t.status.type === (resume ? "notLoaded" : "idle")

const recheck = (
  server: AppServer["Service"],
  guard: LocalGuard,
  read: Service["read"],
  parent: SessionThread,
) =>
  Effect.gen(function* () {
    const current = yield* read(parent.id)
    return unchangedRoot(parent, current) && (yield* installed(server, guard, current))
  })

const matchesOpen = (source: SessionThread, thread: typeof Thread.Type, resume: boolean) =>
  guardableRoot(thread) &&
  thread.cwd === source.cwd &&
  (resume ? thread.id === source.id : thread.id !== source.id && thread.turns.length === 0)

const matchesParent = (parent: SessionThread, source: SessionThread) =>
  canOpen(parent, false) && parent.cwd === source.cwd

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
      const choice = yield* Effect.result(coordinationModels(server, source.model))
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

const refused = (message = "Contrôle local non confirmé.") =>
  Effect.fail(new SessionError({ reason: "unavailable", message }))

/** The same dedicated parent as openParent, started in a project folder without a source chat. */
const openTarget =
  (server: AppServer["Service"], guard: LocalGuard, read: Service["read"]) =>
  (target: GuardedTarget, settings?: GuardedSessionOptions) =>
    Effect.gen(function* () {
      if (!guard.localFolder.test(target.cwd) || managedWorktree.test(target.cwd))
        return yield* refused("Ce dossier ne peut pas accueillir une session encadrée.")
      const choice = yield* Effect.result(coordinationModels(server, target.model))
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

const worktreeSandbox = (readOnly: boolean) =>
  readOnly
    ? { type: "readOnly", networkAccess: false }
    : {
        type: "workspaceWrite",
        writableRoots: [],
        networkAccess: false,
        excludeTmpdirEnvVar: true,
        excludeSlashTmp: true,
      }

const worktreeTurn =
  (
    server: AppServer["Service"],
    guard: LocalGuard,
    read: Service["read"],
    host: Host,
    send: Send,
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
      return yield* send(agentId, text, settings, {
        cwd: agent.cwd,
        runtimeWorkspaceRoots: [agent.cwd],
        approvalPolicy: "never",
        sandboxPolicy: worktreeSandbox(readOnly),
      })
    })

export const toolGuard = (
  server: AppServer["Service"],
  read: Service["read"],
  { worktrees: host, guard }: GuardScope,
  send: Send,
) => {
  const protection: Service["protection"] = (id) =>
    Effect.gen(function* () {
      const t = yield* read(id)
      if (
        !guardableRoot(t) ||
        t.status.type === "notLoaded" ||
        t.status.type === "systemError" ||
        !(yield* installed(server, guard, t))
      )
        return blocked(id)
      const choice = yield* Effect.result(coordinationModels(server, t.model))
      return (yield* recheck(server, guard, read, t)) ? guarded(id, choice) : blocked(id)
    }).pipe(Effect.orElseSucceed(() => blocked(id)))

  const start = worktreeTurn(server, guard, read, host, send)
  return {
    provision: provisionAgent(server, read, send, (parent) =>
      canOpen(parent, false)
        ? recheck(server, guard, read, parent).pipe(Effect.orElseSucceed(() => false))
        : Effect.succeed(false),
    ),
    operations: {
      protection,
      createGuarded: openParent(server, guard, read, false),
      createGuardedAt: openTarget(server, guard, read),
      resumeGuarded: openParent(server, guard, read, true),
      startWorktreeTurn: start(false),
      startReadOnlyWorktreeTurn: start(true),
    },
  }
}
