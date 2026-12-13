import { provide } from "@chatgpt-mod/runtime"
import { Effect } from "effect"

import {
  Sessions,
  SessionSurfaces,
  SessionWorkflow,
  Storage,
  Trackers,
  Worktrees,
} from "../../index.ts"
import { fakeConversation } from "../host/surfaces.tsx"
import { fakeStorage } from "../persistence/storage.ts"
import { fakeTrackers } from "../persistence/trackers.ts"
import { makeTestSessionWorkflow } from "./session-workflow.ts"
import { makeTestSessions } from "./sessions.ts"
import { fakeSessionSurfaces } from "./surfaces.tsx"

export interface TestSessionOptions {
  readonly storage?: Storage["Service"]
  readonly trackers?: Trackers["Service"]
  readonly worktrees?: Worktrees["Service"]
  readonly sessions?: Partial<Sessions["Service"]>
  readonly sessionWorkflow?: Parameters<typeof makeTestSessionWorkflow>[0]
  readonly unsupported?: readonly string[]
}

export const fakeSessions = (root: HTMLElement, options: TestSessionOptions) => {
  const conversation = fakeConversation()
  const sessions = makeTestSessions(options.sessions)
  const sessionWorkflow = makeTestSessionWorkflow(options.sessionWorkflow)
  const surface = fakeSessionSurfaces(
    root,
    conversation,
    options.unsupported?.includes("agent") !== true,
  )
  const storage = options.storage ?? fakeStorage()
  const trackers = options.trackers ?? fakeTrackers()
  const worktrees: Worktrees["Service"] = options.worktrees ?? {
    execute: () => Effect.succeed({ _tag: "Error", code: "PermissionDenied" }),
  }
  return {
    conversation,
    controls: { sessions, sessionWorkflow, surface: surface.handle, storage, trackers, worktrees },
    publishSessions: Effect.all([
      provide(Sessions, sessions.service),
      provide(SessionWorkflow, sessionWorkflow.service),
      provide(SessionSurfaces, surface.service),
      provide(Storage, storage),
      provide(Trackers, trackers),
      provide(Worktrees, worktrees),
    ]),
  }
}
