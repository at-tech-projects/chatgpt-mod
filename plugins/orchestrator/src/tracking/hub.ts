import {
  ChatNavigation,
  type Composer,
  ConversationState,
  Notifications,
  Panels,
  PluginContext,
  Sessions,
  type SessionWorkflow,
  type Storage,
  Tabs,
  type Trackers,
  Workspace,
  type Worktrees,
  writable,
} from "@chatgpt-mod/sdk"
import { type Context, Effect, Scope } from "effect"

import { agentNavigation } from "../agent/focus.ts"
import { canDelegate, hasAssignment } from "./board.ts"
import { watch } from "./checkpoint.ts"
import { watchNativeRequests } from "./native-requests.ts"
import { createBoard, type Follow, type Launch, type Location } from "./tracking.ts"

type Services =
  | Composer
  | ConversationState
  | Notifications
  | PluginContext
  | Sessions
  | SessionWorkflow
  | Storage
  | Trackers
  | Workspace
  | Worktrees
type Monitor = Effect.Success<ReturnType<typeof createBoard>>
export type Hub = Effect.Success<typeof createHub>

const locate = (id: string) =>
  Effect.gen(function* () {
    const workspace = yield* Workspace
    const sessions = yield* Sessions
    let thread = yield* sessions.read(id)
    if (thread.projectId === null || thread.projectId === undefined) {
      // Resolve the new chat after navigation before allocating a project-scoped board.
      yield* workspace.refresh
      thread = yield* sessions.read(id)
    }
    const projects = workspace.projects.get()
    const projectId = thread.projectId ?? thread.cwd
    if (thread.id !== id || !projectId.trim()) return yield* Effect.fail("Projet introuvable.")
    const match =
      projects.status === "ready" ? projects.value.find((item) => item.id === projectId) : undefined
    return { projectId, chatId: id, name: match?.name ?? thread.cwd }
  })

export const inspectorId = "ticket"

const followProtected = Effect.gen(function* () {
  const navigation = yield* ChatNavigation
  const { current } = yield* ConversationState
  const owner = yield* PluginContext
  const tabs = yield* Tabs
  const panels = yield* Panels
  const notices = yield* Notifications
  const active = (id: string) => current.get().chatId === id
  const follow: Follow = (from, to) =>
    Effect.gen(function* () {
      const failed = (message: string) =>
        Effect.gen(function* () {
          if (!active(from)) yield* notices.show({ tone: "warning", title: message })
          return yield* Effect.fail(message)
        })
      if (!active(from))
        return yield* failed("Session créée. Revenez au chat d’origine pour l’ouvrir.")
      const result = yield* navigation.open({ from, to })
      if (result._tag === "Unsupported" || !active(to))
        return yield* failed("Session créée. Revenez au chat d’origine pour réessayer l’ouverture.")
      // The mounted screen resolves the new chat's own board and verifies its protection again.
      const tab = yield* tabs.open(owner.id, inspectorId)
      if (tab._tag === "Supported") return
      if (active(to) && (yield* panels.open(owner.id, inspectorId, "side"))._tag === "Supported")
        return
      return yield* failed("Session créée. Ouvrez son suivi depuis la barre de titre.")
    })
  return follow
})

// A project tab can stay mounted while agents run in the background. Refresh only
// the read-only library when an execution settles. Never wake another scheduler.
const watchProject = (active: Map<string, Monitor>, monitor: Monitor) => {
  const { view } = monitor.board
  let last = view.get().progress
  return Effect.acquireRelease(
    Effect.sync(() =>
      view.subscribe(() => {
        const next = view.get()
        if (next.busy || next.progress === last) return
        last = next.progress
        active.get("library/" + monitor.location.projectId)?.reload()
      }),
    ),
    (unsubscribe) => Effect.sync(unsubscribe),
  )
}

const register =
  (active: Map<string, Monitor>, launch: Launch, follow: Follow) =>
  (key: string, location: Location) =>
    Effect.gen(function* () {
      const existing = active.get(key)
      if (existing) return existing
      const refresh = () => {
        for (const monitor of active.values()) {
          if (monitor.location.projectId === location.projectId && active.get(key) !== monitor)
            monitor.reload()
        }
      }
      const sourceBusy = () => {
        for (const other of active.values()) {
          if (other.location.projectId !== location.projectId || other.location.chatId === null)
            continue
          const view = other.board.view.get()
          if (
            view.busy ||
            view.investigation?.result === null ||
            view.progress.some((row) => hasAssignment(row))
          )
            return true
        }
        return false
      }
      const monitor = yield* createBoard(location, launch, refresh, follow, sourceBusy)
      if (location.chatId === null && location.library !== true) monitor.board.refresh()
      if (location.chatId !== null) yield* watchProject(active, monitor)
      active.set(key, monitor)
      return monitor
    })

// Both tabs can observe the new chat in the same render. A second load during attach
// would start a competing protection check and invalidate the reservation in progress.
const shareOpening = <E>(open: (id: string) => Effect.Effect<void, E>) => {
  const opening = new Map<string, Effect.Effect<void, E>>()
  return (id: string) =>
    Effect.gen(function* () {
      const current = opening.get(id)
      if (current) return yield* current
      const load = yield* Effect.cached(open(id))
      opening.set(id, load)
      return yield* load.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            opening.delete(id)
          }),
        ),
      )
    })
}

const projectFactory =
  (reserve: ReturnType<typeof register>, context: Context.Context<Services>, scope: Scope.Scope) =>
  (library: boolean) =>
  (id: string, name: string) =>
    reserve((library ? "library/" : "settings/") + id, {
      chatId: null,
      projectId: id,
      name,
      library,
    }).pipe(
      Effect.map((item) => item.board),
      Effect.provideContext(context),
      Scope.provide(scope),
    )

export const createHub = Effect.gen(function* () {
  const agents = yield* agentNavigation
  const scope = yield* Effect.scope
  const context = yield* Effect.context<Services>()
  const launch: Launch = (work) => {
    Effect.runForkWith(context)(Effect.forkIn(scope)(Scope.provide(work, scope)))
  }
  const active = new Map<string, Monitor>()
  const boards = writable<ReadonlyMap<string, Monitor>>(new Map())
  const reserve = register(active, launch, yield* followProtected)
  const open = (chatId: string) =>
    Effect.gen(function* () {
      const location = yield* locate(chatId)
      const key = "chat/" + chatId
      const previous = active.get(key)
      if (previous && previous.location.projectId !== location.projectId)
        return yield* Effect.fail("Le projet a changé. Rechargez la fenêtre.")
      const current = yield* reserve(key, location)
      if (previous) current.reload()
      else {
        const openAgent = (ticketId: string, missionId?: string) => {
          launch(agents.show(current.board, chatId, ticketId, missionId))
        }
        const nativeRequests = yield* watchNativeRequests(current.board.view, chatId)
        const board = { ...current.board, openAgent, nativeRequests }
        boards.set(new Map(boards.get()).set(chatId, { ...current, board }))
        yield* attach(current, chatId).pipe(Effect.ignore)
        current.board.refresh()
      }
    })
  yield* (yield* Sessions).onEvent((event) => {
    if (event.kind !== "turn-completed") return
    for (const monitor of active.values()) monitor.onCompletion(event.threadId)
  })
  const project = projectFactory(reserve, context, scope)
  return {
    boards,
    focus: agents.focus,
    fromBoard: agents.fromBoard,
    open: shareOpening((id) => open(id).pipe(Effect.provideContext(context), Scope.provide(scope))),
    settings: project(false),
    library: project(true),
    launch,
  }
})

const attach = (monitor: Monitor, id: string) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const status = yield* sessions.protection(id)
    if (!canDelegate(status) || status.chatId !== id) return
    yield* sessions.requireDelegation(id)
    const verified = yield* sessions.protection(id)
    if (canDelegate(verified) && verified.chatId === id) {
      yield* watch(monitor, id)
      monitor.authorize()
    }
  })
