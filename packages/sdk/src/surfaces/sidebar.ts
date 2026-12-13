import { Context } from "effect"
import type { Effect, Scope } from "effect"

import { useService } from "../react/react-services.tsx"
import { useScoped } from "../react/scoped.ts"

export interface SidebarProject {
  readonly id: string
  readonly name: string
}

export interface SidebarChat {
  readonly id: string
  readonly title: string
}

export type SidebarEntry =
  | { readonly kind: "project"; readonly project: SidebarProject }
  | { readonly kind: "chat"; readonly chat: SidebarChat; readonly project: SidebarProject }

/** Returns true for entries to keep. Combined with other filters as a logical AND. */
export type SidebarFilter = (entry: SidebarEntry) => boolean

export interface SidebarTree {
  readonly project: SidebarProject
  readonly chats: ReadonlyArray<SidebarChat>
}

/** Sidebar of the Codex window, as typed data and capabilities. */
export class Sidebar extends Context.Service<
  Sidebar,
  {
    /** Keeps only the entries accepted by `filter` (see `visibility`) until the scope closes. */
    readonly addFilter: (filter: SidebarFilter) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/Sidebar") {}

/**
 * Search semantics every adapter applies: a chat is shown when it or its project matches; a
 * project is shown when it matches or keeps at least one chat. No filter shows everything.
 */
export const visibility = (tree: SidebarTree, filters: ReadonlyArray<SidebarFilter>) => {
  const keep = (entry: SidebarEntry) => filters.every((filter) => filter(entry))
  const projectMatches = keep({ kind: "project", project: tree.project })
  const chats = tree.chats.map(
    (chat) => projectMatches || keep({ kind: "chat", chat, project: tree.project }),
  )
  return { project: projectMatches || chats.includes(true), chats }
}

/** Registers `filter` while the component is mounted; pass null to show everything. */
export const useSidebarFilter = (filter: SidebarFilter | null) => {
  const sidebar = useService(Sidebar)
  useScoped(() => (filter === null ? null : sidebar.addFilter(filter)), [sidebar, filter])
}
