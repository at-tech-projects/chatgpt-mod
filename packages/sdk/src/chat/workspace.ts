import { Context } from "effect"
import type { Effect } from "effect"

import { useService } from "../react/react-services.tsx"
import { type Loadable, type Readable, useReadable } from "../reactivity/readable.ts"

export interface Project {
  readonly id: string
  readonly name: string
  /** Folders of the project. */
  readonly roots: ReadonlyArray<string>
}

export interface Chat {
  readonly id: string
  readonly title: string
  readonly projectId: string | null
  /** Working directory of the chat. */
  readonly cwd: string
  /** Unix time in seconds. */
  readonly updatedAt: number
  readonly running: boolean
  readonly model: string | null
}

/** Projects and recent chats of the Codex account, kept current by the core. */
export class Workspace extends Context.Service<
  Workspace,
  {
    readonly projects: Readable<Loadable<ReadonlyArray<Project>>>
    /** Most recent non-archived chats, newest first. */
    readonly chats: Readable<Loadable<ReadonlyArray<Chat>>>
    /** Reloads both lists now. */
    readonly refresh: Effect.Effect<void>
  }
>()("@chatgpt-mod/sdk/Workspace") {}

/** Projects of the workspace (inject `Workspace`). */
export const useProjects = () => useReadable(useService(Workspace).projects)

/** Recent chats, optionally only those of one project (null = chats outside any project). */
export const useChats = (filter: { readonly projectId?: string | null } = {}) => {
  const chats = useReadable(useService(Workspace).chats)
  if (chats.status !== "ready" || filter.projectId === undefined) return chats
  return {
    status: "ready",
    value: chats.value.filter((chat) => chat.projectId === filter.projectId),
  } satisfies Loadable<ReadonlyArray<Chat>>
}
