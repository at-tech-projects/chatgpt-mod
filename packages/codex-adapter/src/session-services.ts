import {
  type AppServer,
  type ConversationState,
  makeDelegationPolicy,
  provide,
  Sessions,
  SessionSurfaces,
  SessionWorkflow,
  type Workspace,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { protectAppServer } from "./delegation-policy.ts"
import type { DomWatcher } from "./dom.ts"
import { recoverGuards } from "./guard-recovery.ts"
import type { BuildProfile } from "./profiles.ts"
import { publishProjectServices } from "./project-services.ts"
import { makeSessionSurfaces } from "./session-surfaces.tsx"
import { makeSessionWorkflow } from "./session-workflow.ts"
import { resolveThreadProject } from "./workspace.ts"

export const publishSessionServices = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  bridge: Parameters<typeof publishProjectServices>[0],
  exact: boolean,
  conversation: ConversationState["Service"],
  server: AppServer["Service"],
  workspace: Workspace["Service"],
) =>
  Effect.gen(function* () {
    const surfaces = yield* makeSessionSurfaces(doc, profile, watcher, conversation.current, exact)
    const policy = makeDelegationPolicy()
    const appServer = protectAppServer(server, policy.required)
    yield* provide(SessionSurfaces, surfaces)
    const worktrees = yield* publishProjectServices(bridge)
    const scoped =
      exact && profile.name === "26.1209.22210" && doc.defaultView?.navigator.platform === "Win32"
    const sessions = yield* recoverGuards(bridge, server, policy, scoped ? worktrees : undefined)
    yield* provide(Sessions, {
      ...sessions,
      read: (id, options) =>
        sessions
          .read(id, options)
          .pipe(Effect.map((thread) => resolveThreadProject(thread, workspace))),
    })
    yield* provide(SessionWorkflow, makeSessionWorkflow(appServer))
    return { surfaces, appServer }
  })
