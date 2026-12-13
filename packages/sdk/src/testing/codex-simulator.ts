import type { Plugin } from "@chatgpt-mod/runtime"
import { Effect } from "effect"
import { act } from "react"

import type { SessionEvent } from "../sessions/sessions.ts"
import type { WorktreeAccessReply } from "../worktrees/worktrees.ts"
import { fakeStorage } from "./persistence/storage.ts"
import { fakeTrackers } from "./persistence/trackers.ts"
import { simulatedSessions } from "./sessions/simulated-sessions.ts"
import { testCore } from "./test-core.tsx"
import { simulatedWorktrees } from "./worktrees/simulated-worktrees.ts"

interface SimulatorOptions {
  readonly projectId?: string
  readonly chatId?: string
  /** Explicitly simulate an engine capable of creating a separate, restricted parent. */
  readonly allowProtectedSession?: boolean
  readonly allowGuardedSession?: boolean
  readonly allowWorktrees?: boolean
  readonly requestWorktreeAccess?: WorktreeAccessReply
  readonly trackers?: ReturnType<typeof fakeTrackers>
  readonly storage?: ReturnType<typeof fakeStorage>
}

type Server = ReturnType<typeof simulatedSessions>
type Stores = { storage: ReturnType<typeof fakeStorage>; trackers: ReturnType<typeof fakeTrackers> }

/** A test core on the simulator. The new-chat screen shows the simulated project as selected. */
const simulatedCore = (
  server: Server,
  worktrees: ReturnType<typeof simulatedWorktrees>["service"],
  stores: Stores,
  projectId: string,
  chatId: string,
) => {
  const cwd = server.thread(chatId).cwd
  const instances = { "new-chat.setup": [{ cwd }] }
  const core = testCore({ ...stores, worktrees, sessions: server.service, instances })
  core.workspace.projects.set({
    status: "ready",
    value: [{ id: projectId, name: projectId, roots: [cwd] }],
  })
  return core
}

const controls = (core: ReturnType<typeof testCore>, server: Server) => {
  const emit = async (event: SessionEvent) => {
    await act(async () => {
      core.sessions.emit(event)
      await Effect.runPromise(Effect.yieldNow)
    })
  }
  return {
    emit,
    finish: async (...args: Parameters<Server["finish"]>) => {
      const event = server.finish(...args)
      await emit(event)
      return event
    },
    destroy: async (id: string) => {
      const event = server.destroy(id)
      await emit(event)
      return event
    },
  }
}

/** A persistent in-memory Codex fixture. Each spawn starts a fresh plugin host. */
export const createCodexSimulator = (options: SimulatorOptions = {}) => {
  const {
    projectId = "project",
    chatId = "chat",
    allowProtectedSession = false,
    allowWorktrees = false,
  } = options
  const readOnly = new Set<string>()
  const trees = simulatedWorktrees(
    projectId,
    allowWorktrees,
    readOnly,
    options.requestWorktreeAccess,
  )
  if (allowProtectedSession && options.allowGuardedSession === true)
    throw new Error("Choose one simulated session policy")
  const server = simulatedSessions(
    projectId,
    chatId,
    allowProtectedSession,
    readOnly,
    allowProtectedSession || options.allowGuardedSession === true ? trees.service : undefined,
  )
  const storage = options.storage ?? fakeStorage()
  const trackers = options.trackers ?? fakeTrackers()
  const spawn = async (...plugins: readonly Plugin[]) => {
    const core = simulatedCore(server, trees.service, { storage, trackers }, projectId, chatId)
    const host = await core.start(...plugins)
    core.showChat(chatId)
    return {
      core,
      statuses: host.statuses,
      ...controls(core, server),
      close: async () => {
        try {
          await host.close()
        } finally {
          core.dispose()
        }
      },
    }
  }
  return { spawn, server, trees }
}
