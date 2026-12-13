import {
  AppServerSchemas,
  type Chat,
  type Loadable,
  type Project,
  type SessionThread,
  type Workspace,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Queue, Schema } from "effect"

import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile, SidebarProjectInfo } from "../profiles.ts"
import type { Traffic } from "../traffic/channel.ts"

/** Notifications after which the lists are reloaded (debounced). */
const CHANGES = new Set([
  "thread/started",
  "thread/archived",
  "thread/unarchived",
  "thread/deleted",
  "thread/name/updated",
  "thread/status/changed",
  "thread/project/updated",
  "project/changed",
  "turn/completed",
])
const DEBOUNCE = "400 millis"

type Thread = typeof AppServerSchemas.Thread.Type
type ServerProject = typeof AppServerSchemas.Project.Type

const fetchPage = <I>(traffic: Traffic, method: string, params: unknown, item: Schema.Decoder<I>) =>
  traffic.request(method, params).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Struct({ data: Schema.Array(item) }))),
    Effect.map((page) => page.data),
  )

/**
 * Projects as the sidebar shows them (local folders and app-server projects), with the roots
 * the app-server knows; app-server projects missing from the sidebar come last.
 */
const mergeProjects = (
  sidebar: ReadonlyArray<SidebarProjectInfo>,
  server: ReadonlyArray<ServerProject>,
): ReadonlyArray<Project> => {
  const roots = (project: ServerProject) => project.roots.map((root) => root.path)
  const listed = sidebar.map((entry) => {
    const match = server.find((project) => project.id === entry.id || project.name === entry.name)
    return { id: entry.id, name: entry.name, roots: match === undefined ? [] : roots(match) }
  })
  const extra = server
    .filter(
      (project) => !sidebar.some((entry) => entry.id === project.id || entry.name === project.name),
    )
    .map((project) => ({ id: project.id, name: project.name, roots: roots(project) }))
  return [...listed, ...extra]
}

const normal = (path: string) => path.replaceAll("\\", "/").toLowerCase().replace(/\/$/u, "")

const within = (cwd: string, root: string) =>
  normal(cwd) === normal(root) || normal(cwd).startsWith(`${normal(root)}/`)

/** Some local threads omit projectId in thread/read while the workspace knows their folder. */
export const resolveThreadProject = (
  thread: SessionThread,
  workspace: Workspace["Service"],
): SessionThread => {
  if (thread.projectId !== null && thread.projectId !== undefined) return thread
  const chats = workspace.chats.get()
  const listed =
    chats.status === "ready" ? chats.value.find((item) => item.id === thread.id) : undefined
  if (listed && normal(listed.cwd) !== normal(thread.cwd)) return thread
  const projects = workspace.projects.get()
  const candidates =
    projects.status === "ready"
      ? projects.value.filter((project) => project.roots.some((root) => within(thread.cwd, root)))
      : []
  const projectId = listed?.projectId ?? (candidates.length === 1 ? candidates[0]?.id : undefined)
  return projectId === undefined ? thread : { ...thread, projectId }
}

/** Project of a chat: where the sidebar lists it, else the app-server project, else by folder. */
const toChat = (
  thread: Thread,
  sidebar: ReadonlyArray<SidebarProjectInfo>,
  projects: ReadonlyArray<Project>,
): Chat => ({
  id: thread.id,
  title: thread.name ?? thread.preview,
  projectId:
    sidebar.find((entry) => entry.chatIds.includes(thread.id))?.id ??
    thread.projectId ??
    projects.find((project) => project.roots.some((root) => within(thread.cwd, root)))?.id ??
    null,
  cwd: thread.cwd,
  updatedAt: thread.updatedAt,
  running: thread.status.type === "active",
  model: thread.model,
})

/** Reloads on the notifications that change the lists, at most once per DEBOUNCE. */
const reloadOnChanges = (traffic: Traffic, refresh: Effect.Effect<void>) =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<string>()
    yield* traffic.notifications((method) => {
      if (CHANGES.has(method)) Queue.offerUnsafe(changes, method)
    })
    yield* Queue.take(changes).pipe(
      Effect.andThen(Effect.sleep(DEBOUNCE)),
      Effect.andThen(Queue.clear(changes)),
      Effect.andThen(refresh),
      Effect.forever,
      Effect.forkScoped,
    )
  })

const loadServer = (traffic: Traffic) =>
  Effect.all({
    projects: fetchPage(traffic, "project/list", { limit: 200 }, AppServerSchemas.Project).pipe(
      Effect.catch((error) =>
        Effect.logWarning(`[chatgpt-mod] project/list: ${error.message}`).pipe(Effect.as([])),
      ),
    ),
    threads: fetchPage(
      traffic,
      "thread/list",
      { limit: 100, sortKey: "updated_at" },
      AppServerSchemas.Thread,
    ).pipe(
      Effect.map((value): Loadable<ReadonlyArray<Thread>> => ({ status: "ready", value })),
      Effect.catch((error) =>
        Effect.succeed({ status: "unsupported", reason: `thread/list: ${error.message}` } as const),
      ),
    ),
  })

/** Projects and recent chats, kept current from the sidebar and the app-server notifications. */
export const makeWorkspace = (
  doc: Document,
  profile: BuildProfile,
  traffic: Traffic,
  watcher: DomWatcher,
) =>
  Effect.gen(function* () {
    const projects = writable<Loadable<ReadonlyArray<Project>>>({ status: "loading" })
    const chats = writable<Loadable<ReadonlyArray<Chat>>>({ status: "loading" })
    let server: Effect.Success<ReturnType<typeof loadServer>> = {
      projects: [],
      threads: { status: "loading" },
    }
    let sidebarKey = ""
    const publish = () => {
      const sidebar = profile.sidebarProjects(doc)
      const merged = mergeProjects(sidebar, server.projects)
      const threads = server.threads
      projects.set({ status: "ready", value: merged })
      chats.set(
        threads.status === "ready"
          ? {
              status: "ready",
              value: threads.value.map((thread) => toChat(thread, sidebar, merged)),
            }
          : threads,
      )
    }
    yield* watcher.subscribe(() => {
      const key = JSON.stringify(profile.sidebarProjects(doc))
      if (key === sidebarKey) return
      sidebarKey = key
      publish()
    })
    const refresh = loadServer(traffic).pipe(
      Effect.tap((loaded) =>
        Effect.sync(() => {
          server = loaded
          publish()
        }),
      ),
      Effect.asVoid,
    )
    yield* reloadOnChanges(traffic, refresh)
    yield* Effect.forkScoped(refresh)
    return { projects, chats, refresh } satisfies Workspace["Service"]
  })
