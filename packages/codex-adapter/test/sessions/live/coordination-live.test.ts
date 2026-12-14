import { expect, test } from "bun:test"

import {
  type AgentScope,
  openAgentJobs,
  openStorage,
  PluginContext,
  Sessions,
  Storage,
  type Worktrees,
} from "@chatgpt-mod/sdk"
import { fakeStorage } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { localGuards } from "../../../src/sessions/guard-config.ts"
import { receiptOf, withGuardRecovery } from "../../../src/sessions/guard-recovery.ts"
import { makeSessions } from "../../../src/sessions/host.ts"
import { offlineCatalog } from "./guard.ts"
import { editModel, proxiedModel, strictModel } from "./provider.ts"
import { connectProfile, enabled, liveProfile } from "./server.ts"

const macos = navigator.platform === "MacIntel"
const guard = macos ? localGuards.macos : localGuards.windows
const noWorktree: Worktrees["Service"] = {
  execute: () => Effect.succeed({ _tag: "Error", code: "Conflict" }),
}
const context = { id: "coordination-test", name: "Coordination test", publish: () => Effect.void }

// Every coordination request of the first v1 model fails before any output. The custom provider
// gets no tool output, so the next model is asked once, through the turn instructions as well.
const verifyFallback = Effect.gen(function* () {
  const profile = yield* liveProfile
  const live = offlineCatalog(
    yield* connectProfile(profile),
    [strictModel, proxiedModel],
    [editModel],
  )
  const storage = yield* openStorage({ projectId: "codex-adapter", chatId: null }).pipe(
    Effect.provideService(Storage, fakeStorage()),
    Effect.provideService(PluginContext, context),
  )
  const scope = { worktrees: noWorktree, guard, saved: receiptOf(storage) }
  const sessions = withGuardRecovery(makeSessions(live.server, undefined, scope), storage)
  if (!sessions.createGuardedAt) throw new Error("Missing guarded target")
  const root = yield* sessions.createGuardedAt({ cwd: live.cwd, model: editModel })
  const thread = yield* sessions.read(root.chatId)
  const target: AgentScope = { chatId: root.chatId, projectId: thread.projectId ?? thread.cwd }
  const plugin = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(Sessions, sessions),
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, context),
    )
  yield* Effect.scoped(
    plugin(
      Effect.gen(function* () {
        const jobs = yield* openAgentJobs(target)
        yield* sessions.requireDelegation(target.chatId)
        expect((yield* sessions.protection(target.chatId)).status).toBe("guarded")
        // An explicit strict model is asked once: no child, no other model, guard kept.
        const explicit = yield* Effect.flip(
          jobs.spawnAgent("explicit", { coordinationModel: strictModel }),
        )
        expect(explicit).toMatchObject({ reason: "DispatchFailed" })
        expect(live.provider.requestsFor(strictModel)).toBe(1)
        expect(live.provider.requestsFor(proxiedModel)).toBe(0)
        expect((yield* sessions.protection(target.chatId)).status).toBe("guarded")
        expect((yield* sessions.children(target.chatId)).data).toHaveLength(0)
        // Automatic choice: the next model once, then remembered.
        const first = yield* jobs.spawnAgent("explicit")
        expect(first.parentThreadId).toBe(target.chatId)
        expect(live.provider.requestsFor(strictModel)).toBe(2)
        const receipt = yield* receiptOf(storage)(target.chatId)
        expect(receipt).toMatchObject({ coordination: proxiedModel })
        expect(receipt?.channel).toBeUndefined()
        const proof = yield* sessions.protection(target.chatId)
        expect(proof.reason).toContain("La coordination utilise " + proxiedModel)
        yield* jobs.spawnAgent("second")
        expect(live.provider.requestsFor(strictModel)).toBe(2)
        expect(live.provider.orphanOutputs()).toBe(0)
        expect((yield* sessions.read(target.chatId)).model).toBe(editModel)
      }),
    ),
  )
})

test.skipIf(!enabled || !(Bun.env["OS"] === "Windows_NT" || macos))(
  "a provider that refuses every coordination request falls back once to the next model and keeps it",
  async () => {
    await Effect.runPromise(verifyFallback.pipe(Effect.timeout("60 seconds"), Effect.scoped))
  },
  70000,
)
