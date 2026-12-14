import {
  openAgentWorktrees,
  PluginContext,
  Sessions,
  Storage,
  type WorktreeReply,
  type WorktreeRequest,
  Worktrees,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { scope, thread } from "../fixtures/agent-fixture.ts"

type Execute = (request: WorktreeRequest) => Effect.Effect<WorktreeReply>

/** Children bound to their copy. `busy` simulates a turn still running. */
export const client = (execute: Execute) => {
  const state = { busy: false }
  const paths = new Map<string, string>()
  const { service } = makeTestSessions({
    read: (id) =>
      Effect.succeed({
        ...thread(id),
        cwd: paths.get(id) ?? "/project",
        ...(state.busy && id !== scope.chatId && { status: { type: "active", activeFlags: [] } }),
      }),
    bindWorktree: (id, cwd) =>
      Effect.sync(() => {
        paths.set(id, cwd)
      }),
  })
  const storage = fakeStorage()
  return {
    state,
    run: <A>(
      use: (
        trees: Effect.Success<ReturnType<typeof openAgentWorktrees>>,
      ) => Effect.Effect<A, string>,
    ) =>
      Effect.runPromise(
        Effect.scoped(openAgentWorktrees(scope).pipe(Effect.flatMap(use))).pipe(
          Effect.provideService(Sessions, service),
          Effect.provideService(Worktrees, { execute }),
          Effect.provideService(Storage, storage),
          Effect.provideService(PluginContext, {
            id: "pilot",
            name: "Pilot",
            publish: () => Effect.void,
          }),
        ),
      ),
  }
}
