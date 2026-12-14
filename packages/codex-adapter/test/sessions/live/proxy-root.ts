import { expect } from "bun:test"

import {
  type AgentScope,
  openAgentJobs,
  openStorage,
  PluginContext,
  Sessions,
  Storage,
} from "@chatgpt-mod/sdk"
import { fakeStorage } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { localGuards } from "../../../src/sessions/guard-config.ts"
import { receiptOf, withGuardRecovery } from "../../../src/sessions/guard-recovery.ts"
import { makeSessions } from "../../../src/sessions/host.ts"
import { offlineCatalog } from "./guard.ts"
import { editModel } from "./provider.ts"
import { connectProfile, liveProfile, type Route } from "./server.ts"

export const macos = navigator.platform === "MacIntel"
const guard = macos ? localGuards.macos : localGuards.windows
const noWorktree = {
  execute: () => Effect.succeed({ _tag: "Error", code: "Conflict" } as const),
}
const context = { id: "proxy-test", name: "Proxy test", publish: () => Effect.void }
// A guarded root on the real CLI, with the adapter's private receipt.
export const guardedRoot = (v1: readonly string[], work: string, route: Route = "custom") =>
  Effect.gen(function* () {
    const profile = yield* liveProfile
    const live = offlineCatalog(yield* connectProfile({ ...profile, route }), v1, [editModel])
    const storage = yield* openStorage({ projectId: "codex-adapter", chatId: null }).pipe(
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, context),
    )
    const scope = { worktrees: noWorktree, guard, saved: receiptOf(storage) }
    const sessions = withGuardRecovery(makeSessions(live.server, undefined, scope), storage)
    if (!sessions.createGuardedAt) throw new Error("Missing guarded target")
    const root = yield* sessions.createGuardedAt({ cwd: live.cwd, model: work })
    const thread = yield* sessions.read(root.chatId)
    const target: AgentScope = { chatId: root.chatId, projectId: thread.projectId ?? thread.cwd }
    const jobs = yield* openAgentJobs(target).pipe(
      Effect.provideService(Sessions, sessions),
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, context),
    )
    yield* sessions.requireDelegation(target.chatId)
    expect((yield* sessions.protection(target.chatId)).status).toBe("guarded")
    return { live, sessions, jobs, chatId: target.chatId, receipt: receiptOf(storage) }
  })
export type Root = Effect.Success<ReturnType<typeof guardedRoot>>
