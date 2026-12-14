import { expect, test } from "bun:test"

import {
  type AgentScope,
  openAgentJobs,
  PluginContext,
  Sessions,
  Storage,
  type Worktrees,
} from "@chatgpt-mod/sdk"
import { fakeStorage } from "@chatgpt-mod/sdk/testing"
import { Effect, Schedule } from "effect"

import { localGuards } from "../../../src/sessions/guard-config.ts"
import { makeSessions } from "../../../src/sessions/host.ts"
import { rootTurnInstructions } from "../../../src/sessions/root-instructions.ts"
import { offlineCatalog } from "./guard.ts"
import { prompts } from "./provider.ts"
import { connectProfile, enabled, liveProfile } from "./server.ts"

type Live = Effect.Success<ReturnType<typeof connectProfile>>

const macos = navigator.platform === "MacIntel"
const guard = macos ? localGuards.macos : localGuards.windows
const options = { maxConcurrentThreads: 2 }
// ASCII part of the per-turn rules. The fixture sees them in the coordination requests.
const marker = rootTurnInstructions.slice(0, 46)
const noWorktree: Worktrees["Service"] = {
  execute: () => Effect.succeed({ _tag: "Error", code: "Conflict" }),
}

const plugin =
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  (sessions: Sessions["Service"]) =>
    effect.pipe(
      Effect.provideService(Sessions, sessions),
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "places-test",
        name: "Places test",
        publish: () => Effect.void,
      }),
    )

const until = <A, E>(probe: Effect.Effect<A | undefined, E>) =>
  probe.pipe(
    Effect.repeat({ schedule: Schedule.spaced("100 millis"), until: (v) => v !== undefined }),
    Effect.timeout("15 seconds"),
    Effect.flatMap(Effect.fromNullishOr),
  )

const client = (live: Live) =>
  makeSessions(live.server, undefined, {
    worktrees: noWorktree,
    guard,
    saved: () => Effect.succeed({ options }),
  })

// Two places: the third child is refused, archiving frees nothing, a reload at rest frees both
// while a child is still in its turn, and the reloaded root receives the per-turn rules.
const exercise = (live: Live, sessions: Sessions["Service"], scope: AgentScope) =>
  Effect.gen(function* () {
    const jobs = yield* openAgentJobs(scope)
    yield* sessions.requireDelegation(scope.chatId)
    expect((yield* sessions.protection(scope.chatId)).status).toBe("guarded")
    const first = yield* jobs.spawnAgent("first")
    const second = yield* jobs.spawnAgent("second")
    expect(yield* Effect.flip(jobs.spawnAgent("third"))).toMatchObject({ reason: "SpawnRefused" })
    yield* sessions.archive(first.id)
    expect(yield* Effect.flip(jobs.spawnAgent("after-archive"))).toMatchObject({
      reason: "SpawnRefused",
    })
    const slow = yield* jobs.dispatch("slow", second.id, prompts.slow)
    expect(slow.status).toBe("inProgress")
    const before = live.provider.requests()
    if (!sessions.recycleGuarded) throw new Error("Missing reload")
    expect((yield* sessions.recycleGuarded(scope.chatId)).status).toBe("guarded")
    expect((yield* jobs.reconcile("slow")).status).toBe("inProgress")
    const third = yield* jobs.spawnAgent("third", { retryRefused: true })
    expect(third.parentThreadId).toBe(scope.chatId)
    expect(live.provider.sentSince(before, marker)).toBe(true)
    const done = yield* until(
      jobs
        .reconcile("slow")
        .pipe(Effect.map((job) => (job.status === "inProgress" ? undefined : job))),
    )
    expect(done.status).toBe("completed")
    yield* jobs.spawnAgent("fourth")
    expect(yield* Effect.flip(jobs.spawnAgent("fifth"))).toMatchObject({ reason: "SpawnRefused" })
    expect((yield* sessions.protection(scope.chatId)).status).toBe("guarded")
  })

const verifyPlaces = Effect.gen(function* () {
  const profile = yield* liveProfile
  const connect = connectProfile(profile).pipe(Effect.map((live) => offlineCatalog(live)))
  const scope = yield* Effect.scoped(
    Effect.gen(function* () {
      const live = yield* connect
      const sessions = client(live)
      if (!sessions.createGuardedAt) throw new Error("Missing guarded target")
      const root = yield* sessions.createGuardedAt({ cwd: live.cwd, model: "offline" }, options)
      const thread = yield* sessions.read(root.chatId)
      const target = { chatId: root.chatId, projectId: thread.projectId ?? thread.cwd }
      yield* Effect.scoped(plugin(exercise(live, sessions, target))(sessions))
      return target
    }),
  )
  // A new process forgets the created agents too. The rules come back with the first request.
  const live = yield* connect
  const sessions = client(live)
  if (!sessions.resumeGuarded) throw new Error("Missing resume")
  expect((yield* sessions.resumeGuarded(scope.chatId, options)).status).toBe("guarded")
  const before = live.provider.requests()
  yield* Effect.scoped(
    plugin(
      Effect.gen(function* () {
        const jobs = yield* openAgentJobs(scope)
        yield* sessions.requireDelegation(scope.chatId)
        yield* sessions.protection(scope.chatId)
        yield* jobs.spawnAgent("after-restart")
        yield* jobs.spawnAgent("after-restart-2")
      }),
    )(sessions),
  )
  expect(live.provider.sentSince(before, marker)).toBe(true)
})

// Only bun run test:session-live starts a CLI. The guard exists for Windows and macOS.
const guardPlatform = Bun.env["OS"] === "Windows_NT" || macos
test.skipIf(!enabled || !guardPlatform)(
  "agent places: a refusal at capacity, no effect from archiving, a reload during a child turn and the rules after resume",
  async () => {
    await Effect.runPromise(verifyPlaces.pipe(Effect.timeout("80 seconds"), Effect.scoped))
  },
  90000,
)
