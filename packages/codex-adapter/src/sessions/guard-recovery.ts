import {
  defineStore,
  GuardedSessionOptions,
  type AppServer,
  openStorage,
  SessionError,
  type SessionProtection,
  type Sessions,
  type SessionThread,
  type SessionTurn,
  Storage,
  type StorageClient,
} from "@chatgpt-mod/sdk"
import { createdChild } from "@chatgpt-mod/shared"
import { Deferred, Effect, Equal, Schedule, Schema } from "effect"

import { makeStorage } from "../projects/storage.ts"
import type { CoreBridge } from "../traffic/channel.ts"
import { DispatchReceipt, SaveDispatch } from "./coordination-models.ts"
import { type LocalGuard, sessionFlags } from "./guard-config.ts"
import { makeSessions } from "./host.ts"
import { guardableRoot } from "./protection.ts"

type Service = Sessions["Service"]
const Parent = Schema.Struct({
  id: Schema.NonEmptyString.check(Schema.isTrimmed()),
  cwd: Schema.NonEmptyString,
  options: Schema.optionalKey(GuardedSessionOptions),
  dispatch: Schema.optionalKey(DispatchReceipt),
})
const record = defineStore("guarded-parent", 1, Parent)

const matches = (thread: SessionThread, saved: typeof Parent.Type) =>
  guardableRoot(thread) && thread.id === saved.id && thread.cwd === saved.cwd

// Only the fixed system request may have chosen the coordination model, never a prompt.
const lastDispatch = (data: ReadonlyArray<SessionTurn>, id: string, turnId: string) => {
  const [last] = data
  return (
    data.length === 1 &&
    last?.id === turnId &&
    last.status === "completed" &&
    last.error === null &&
    last.itemsView === "full" &&
    createdChild(last.items, id, ({ kind }) => kind === "agent-dispatch") !== null
  )
}

const blocked = (chatId: string): SessionProtection => ({
  chatId,
  status: "blocked",
  reason: "Parent ou contrôle local non confirmé. Vérifiez le chat avant de continuer.",
})

const confirm = (sessions: Service, id: string, saved?: typeof Parent.Type) =>
  Effect.gen(function* () {
    const proof = yield* sessions.protection(id)
    if (proof.chatId !== id || proof.status !== "guarded") return
    // The catalog lookup can outlive the user's model selection.
    const parent = yield* sessions.read(id)
    if (parent.status.type !== "idle" || !matches(parent, saved ?? { id, cwd: parent.cwd })) return
    return { parent, proof }
  })

const restoreWorkModel = (sessions: Service, saved: typeof Parent.Type) =>
  Effect.gen(function* () {
    const { id, dispatch } = saved
    const initial = yield* confirm(sessions, id, saved)
    if (!dispatch || initial?.parent.model !== dispatch.coordinationModel) return initial?.proof
    const { data } = yield* sessions.listTurns(id, {
      sortDirection: "desc",
      limit: 1,
      itemsView: "full",
    })
    // History lookup may outlive the guard or the user's model selection.
    const current = yield* confirm(sessions, id, saved)
    if (
      current?.parent.model !== dispatch.coordinationModel ||
      !lastDispatch(data, id, dispatch.turnId)
    )
      return current?.proof
    yield* sessions.updateThreadSettings(id, { model: dispatch.workModel })
    return (yield* confirm(sessions, id, saved))?.proof
  })

// The automatic and explicit paths must agree on the identity of a saved parent.
const resumeSaved = (sessions: Service, saved: typeof Parent.Type, thread: SessionThread) =>
  Effect.gen(function* () {
    const { id } = saved
    if (!sessions.resumeGuarded || !matches(thread, saved) || thread.status.type !== "notLoaded")
      return blocked(id)
    const proof = yield* sessions.resumeGuarded(id, saved.options)
    if (proof.status !== "guarded" || proof.chatId !== id) return blocked(id)
    return (yield* restoreWorkModel(sessions, saved)) ?? blocked(id)
  })

// A receipt is a hint to restore session flags at cold start, never proof of protection.
export const restoreGuard = (sessions: Service, saved: typeof Parent.Type) =>
  Effect.gen(function* () {
    if (!sessions.resumeGuarded) return
    const thread = yield* sessions.read(saved.id).pipe(
      Effect.retry({
        times: 90,
        schedule: Schedule.spaced("50 millis"),
        while: (error) => error.reason === "unavailable",
      }),
    )
    yield* resumeSaved(sessions, saved, thread)
  })

const storageWarning = () => Effect.logWarning("Guarded parent recovery unavailable.")
const unconfirmed = () =>
  new SessionError({ reason: "unavailable", message: "Session encadrée non confirmée." })

const parentReceipt = (parent: SessionThread, options?: GuardedSessionOptions) => ({
  id: parent.id,
  cwd: parent.cwd,
  ...(options && { options }),
})

const remember =
  (
    sessions: Service,
    storage: StorageClient,
    operation: NonNullable<Service["createGuarded"]>,
    resume: boolean,
  ) =>
  (id: string, options?: GuardedSessionOptions) =>
    Effect.gen(function* () {
      // Close the SDK's ordinary route before awaiting storage, even if preflight refuses.
      // A cold thread normally reports blocked until resumeGuarded installs the hook.
      if (resume) yield* sessions.protection(id)
      const snapshot = yield* storage.read(record).pipe(Effect.catch(storageWarning))
      if (resume) {
        if (!snapshot) return blocked(id)
        if (snapshot.value?.id === id)
          return yield* resumeSaved(sessions, snapshot.value, yield* sessions.read(id))
        if (options !== undefined) return blocked(id)
      }
      const result = yield* operation(id, options)
      if (result.status !== "guarded") return result
      const current = yield* confirm(sessions, result.chatId)
      if (!current) return blocked(id)
      if (!snapshot) return current.proof
      const receipt = parentReceipt(current.parent, options)
      yield* storage
        .compareAndSet(record, snapshot.revision, receipt)
        .pipe(Effect.catch(storageWarning))
      return (yield* confirm(sessions, result.chatId, receipt))?.proof ?? blocked(id)
    })

export const withGuardRecovery = (sessions: Service, storage: StorageClient): Service => {
  const { createGuarded, createGuardedAt, resumeGuarded, recycleGuarded } = sessions
  if (!createGuarded) return sessions
  return {
    ...sessions,
    createGuarded: remember(sessions, storage, createGuarded, false),
    // Same receipt as from a source chat. Without a source to keep, a refusal is a failure.
    ...(createGuardedAt && {
      createGuardedAt: (target, options) =>
        remember(
          sessions,
          storage,
          (_, settings) => createGuardedAt(target, settings),
          false,
        )("", options).pipe(
          Effect.filterOrFail((proof) => proof.status === "guarded", unconfirmed),
        ),
    }),
    ...(resumeGuarded && { resumeGuarded: remember(sessions, storage, resumeGuarded, true) }),
    // Like a cold resume, Codex can reload the model of the last coordination turn.
    ...(recycleGuarded && {
      recycleGuarded: (id) =>
        Effect.gen(function* () {
          const proof = yield* recycleGuarded(id)
          if (proof.status !== "guarded") return proof
          const snapshot = yield* storage.read(record).pipe(Effect.catch(storageWarning))
          if (snapshot?.value?.id !== id) return blocked(id)
          return (yield* restoreWorkModel(sessions, snapshot.value)) ?? blocked(id)
        }),
    }),
    requestAgent: (id) =>
      sessions.requestAgent(id).pipe(
        Effect.provideService(SaveDispatch, (parent, dispatch) =>
          Effect.gen(function* () {
            const { value, revision } = yield* storage.read(record)
            if (value && matches(parent, value))
              yield* storage.compareAndSet(record, revision, { ...value, dispatch })
          }).pipe(Effect.catch(() => Effect.logWarning("Could not save dispatch for recovery."))),
        ),
      ),
  }
}

const withAgents = Schema.is(
  Schema.Struct({
    config: Schema.Struct({
      agents: Schema.Struct({
        default_subagent_model: Schema.optionalKey(Schema.NonEmptyString),
        max_concurrent_threads_per_session: Schema.optionalKey(
          GuardedSessionOptions.fields.maxConcurrentThreads,
        ),
      }),
    }),
  }),
)

// Recognize the adapter's own request for scheduling only. The server must confirm the hook.
const guardedResume = (params: unknown, threadId: string, guard: LocalGuard) => {
  const agents = withAgents(params) ? params.config.agents : undefined
  const maxConcurrentThreads = agents?.max_concurrent_threads_per_session
  const options = maxConcurrentThreads === undefined ? undefined : { maxConcurrentThreads }
  return Equal.equals(params, {
    ...sessionFlags(guard, agents?.default_subagent_model, options),
    threadId,
    excludeTurns: true,
  })
}

// The renderer may restore its last route while the local client is still starting.
// Only wait for this receipt's parent. The guarded resume must pass through immediately.
export const restoreBeforeNavigation = (
  server: Pick<AppServer["Service"], "interceptRequests">,
  id: string,
  restore: ReturnType<typeof restoreGuard>,
  guard: LocalGuard,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const ready = yield* Deferred.make<boolean>()
      const run = Effect.runPromiseWith(yield* Effect.context())
      const wait = Deferred.await(ready).pipe(Effect.timeoutOption("2 seconds"))
      const same = Schema.is(Schema.Struct({ threadId: Schema.Literal(id) }))
      yield* server.interceptRequests("thread/resume", async (params) => {
        if (same(params) && !guardedResume(params, id, guard)) await run(wait)
        return params
      })
      yield* restore.pipe(Effect.ensuring(Deferred.succeed(ready, true)))
    }),
  )

export const recoverGuards = (
  bridge: CoreBridge | undefined,
  ...args: Parameters<typeof makeSessions>
) =>
  Effect.gen(function* () {
    const [server, policy, scope] = args
    if (!scope || bridge?.channels.storage === undefined) return makeSessions(...args)
    const { guard } = scope
    const storage = yield* openStorage({ projectId: "codex-adapter", chatId: null }).pipe(
      Effect.provideService(Storage, makeStorage(bridge)),
    )
    // Only the receipt of this exact root may supply the options of a reload.
    const saved = (id: string) =>
      storage.read(record).pipe(
        Effect.map(({ value }) => (value?.id === id ? value : undefined)),
        Effect.mapError(
          () => new SessionError({ reason: "unavailable", message: "Reçu de session illisible." }),
        ),
      )
    const sessions = makeSessions(server, policy, { ...scope, saved })
    yield* storage.read(record).pipe(
      Effect.flatMap(({ value }) =>
        value
          ? restoreBeforeNavigation(server, value.id, restoreGuard(sessions, value), guard)
          : Effect.void,
      ),
      Effect.catch(() =>
        Effect.logWarning("Guard restoration unavailable. Checking again on use."),
      ),
      Effect.forkScoped,
    )
    return withGuardRecovery(sessions, storage)
  })
