import {
  ChatNavigation,
  contextMenu,
  ConversationState,
  defineTab,
  Notifications,
  Panels,
  PluginContext,
  registerTab,
  Sessions,
  Tabs,
  useReadable,
  Workspace,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { Board } from "../tracking/board.ts"
import { discuss } from "../tracking/discussion.ts"
import type { Hub } from "../tracking/hub.ts"
import { sessionCapacity } from "../tracking/local-guard.ts"
import { ProjectView } from "../views/project/project-view.tsx"

const projectTab = "project"
type Target = { id: string; name: string }
export type OpenSession = (chatId: string | null, ticketId?: string) => void
const createSession =
  (workspace: Workspace["Service"], sessions: Sessions["Service"], hub: Hub) =>
  (projectId: string, ticketId?: string) =>
    Effect.gen(function* () {
      const projects = workspace.projects.get()
      const project =
        projects.status === "ready" ? projects.value.find((p) => p.id === projectId) : undefined
      const cwd = project?.roots.length === 1 ? project.roots[0] : undefined
      if (cwd === undefined || !sessions.createGuardedAt || !sessions.startGuardedDiscussion)
        return yield* Effect.fail(
          "Choisissez la racine du projet dans Nouveau chat et activez Orchestrator.",
        )
      const { chatId } = yield* sessions.createGuardedAt(
        { cwd, model: null, name: "Pilotage du projet" },
        { maxConcurrentThreads: sessionCapacity },
      )
      const root = yield* sessions.read(chatId)
      if ((root.projectId ?? root.cwd) !== projectId)
        return yield* Effect.fail("La session créée ne correspond pas au projet.")
      yield* discuss(
        hub.boards.get(),
        chatId,
        ticketId === undefined
          ? "Aide-moi à piloter les tickets de ce projet. Indique la prochaine décision utile sans lancer de travail."
          : "Parle uniquement du ticket marqué (sélection). Explique son état en une phrase et la prochaine action possible. Attends ma confirmation dans l’interface.",
        ticketId ?? null,
      )
      return chatId
    })

const sessionNavigation = (hub: Hub) =>
  Effect.gen(function* () {
    const navigation = yield* ChatNavigation
    const { current } = yield* ConversationState
    const workspace = yield* Workspace
    const sessions = yield* Sessions
    const owner = yield* PluginContext
    const tabs = yield* Tabs
    const notices = yield* Notifications
    const create = createSession(workspace, sessions, hub)
    return (projectId: string): OpenSession =>
      (chatId, ticketId) => {
        const from = current.get().chatId
        hub.launch(
          Effect.gen(function* () {
            const to = chatId ?? (yield* create(projectId, ticketId))
            const thread = yield* sessions.read(to)
            if (
              thread.id !== to ||
              thread.parentThreadId !== null ||
              (thread.projectId ?? thread.cwd) !== projectId
            )
              return yield* Effect.fail("Session hors du projet.")
            if (from !== to && (yield* navigation.open({ from, to }))._tag === "Unsupported")
              return yield* Effect.fail("Ouvrez la session depuis la barre latérale.")
            yield* hub.open(to).pipe(Effect.mapError(() => "Suivi indisponible."))
            if (ticketId !== undefined) hub.boards.get().get(to)?.board.select(ticketId)
            yield* tabs.open(owner.id, "ticket", { fullView: false })
          }).pipe(
            Effect.catch((error) =>
              notices.show({
                tone: "warning",
                title: typeof error === "string" ? error : error.message,
              }),
            ),
          ),
        )
      }
  })

export const registerProject = (hub: Hub) =>
  Effect.gen(function* () {
    const target = writable<{ board: Board; target: Target } | null>(null)
    const tabs = yield* Tabs
    const panels = yield* Panels
    const owner = yield* PluginContext
    const notices = yield* Notifications
    const open = yield* sessionNavigation(hub)
    const tab = defineTab({
      id: projectTab,
      title: "Détails du projet",
      icon: "folder",
      component: () => {
        const entry = useReadable(target)
        return entry ? (
          <ProjectView
            key={entry.target.id}
            board={entry.board}
            hub={hub}
            open={open(entry.target.id)}
          />
        ) : (
          <p>Choisissez Détails du projet dans le menu du projet.</p>
        )
      },
    })
    yield* registerTab(tab)
    let request = 0
    yield* contextMenu.add({
      target: "project",
      label: "Détails du projet",
      icon: "folder",
      onSelect: ({ target: project }) =>
        Effect.gen(function* () {
          const token = ++request
          const { projectId: id } = project
          const name = project.name ?? id
          const board = yield* hub.library(id, name)
          if (token !== request) return
          target.set({ board, target: { id, name } })
          board.refresh()
          const result = yield* tabs.open(owner.id, projectTab, { fullView: true })
          if (
            result._tag === "Unsupported" &&
            (yield* panels.open(owner.id, projectTab, "side"))._tag === "Unsupported"
          )
            yield* notices.show({ tone: "warning", title: "Détails du projet indisponibles." })
        }),
    })
  })
