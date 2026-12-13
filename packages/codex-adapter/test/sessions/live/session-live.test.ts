import { expect, test } from "bun:test"

import {
  type AgentScope,
  type ChatWorkflow,
  AppServerError,
  agentResult,
  availableAgents,
  interruptActiveTurn,
  openAgentJobs,
  openAgentWorktrees,
  PluginContext,
  resolveActiveTurn,
  rootAgentScope,
  Sessions,
  type SessionThread,
  type SessionTokenCounts,
  Storage,
  Worktrees,
} from "@chatgpt-mod/sdk"
import { fakeStorage } from "@chatgpt-mod/sdk/testing"
import { Effect, Schedule, Schema } from "effect"

import { makeSessions } from "../../../src/sessions/host.ts"
import { makeSessionWorkflow } from "../../../src/sessions/workflow.ts"
import { verifyThreadGuard } from "./guard.ts"
import { verifyParentHooks } from "./parent-hooks.ts"
import { prompts } from "./provider.ts"
import { connectProfile, enabled, liveProfile, liveServer } from "./server.ts"

type Live = Effect.Success<typeof liveServer>
type Service = Sessions["Service"]

// Repeat observations only. Never replay a command after an ambiguous response.
const waitFor = <A, E>(label: string, probe: Effect.Effect<A, E>) =>
  probe.pipe(
    Effect.repeat({
      schedule: Schedule.spaced("50 millis"),
      until: (value) => value !== undefined && value !== null,
    }),
    Effect.timeoutOrElse({
      duration: "12 seconds",
      orElse: () =>
        Effect.fail(
          new AppServerError({ method: "poll", message: `Timed out waiting for ${label}` }),
        ),
    }),
    Effect.flatMap(Effect.fromNullishOr),
  )

const received = (live: Live, marker: string) =>
  waitFor(
    marker,
    Effect.sync(() => (live.provider.received(marker) ? true : undefined)),
  )

const idle = (sessions: Service, id: string) =>
  waitFor(
    "idle thread",
    sessions
      .read(id)
      .pipe(Effect.map((thread) => (thread.status.type === "idle" ? thread : undefined))),
  )

const workflow = (live: Live, sessions: Service, parent: SessionThread, chat: ChatWorkflow) =>
  Effect.gen(function* () {
    const id = parent.id
    expect((yield* chat.preparePlan("Offline plan")).length).toBeGreaterThan(0)
    expect(yield* chat.goal.read()).toBeNull()
    expect((yield* chat.queue.list()).items).toHaveLength(0)
    const active = yield* sessions.startTurn(id, prompts.start)
    if (live.version?.includes("/0.177.") === true) expect(active).toHaveProperty("clientTurnId")
    yield* received(live, prompts.start)
    expect(yield* sessions.steerTurn(id, active.id, "local update")).toBe(active.id)
    const queued = yield* chat.queue.add("queued fixture", crypto.randomUUID())
    const edited = yield* chat.queue.edit(queued, "updated fixture")
    expect(edited.text).toBe("updated fixture")
    expect(yield* chat.queue.remove(edited.id)).toBe(true)
    yield* sessions.interruptTurn(id, active.id)
    yield* idle(sessions, id)

    const root = yield* chat.review({ type: "custom", instructions: prompts.review })
    expect(root.chatId).toBe(id)
    yield* received(live, prompts.review)
    yield* waitFor("review worker", resolveActiveTurn(sessions, root))
    expect(yield* interruptActiveTurn(root)).toBe(true)
    yield* idle(sessions, root.chatId)

    const goal = yield* chat.goal.change({
      objective: "offline",
      status: "paused",
      tokenBudget: 100,
    })
    expect(goal.status).toBe("paused")
    expect(yield* chat.goal.clear()).toBe(true)
    expect(
      (yield* sessions.listTurns(id)).data.some(
        (turn) => turn.id === active.id && turn.status === "interrupted",
      ),
    ).toBe(true)
    expect((yield* sessions.resume(id)).thread.id).toBe(id)
    const fork = yield* sessions.fork(id, { ephemeral: true })
    expect(fork.forkedFromId).toBe(id)
    expect(fork.parentThreadId).toBeNull()
    expect(fork.ephemeral).toBe(true)
  })

const delegation = (live: Live, sessions: Service, parent: SessionThread) =>
  Effect.gen(function* () {
    const active = yield* sessions.startTurn(parent.id, prompts.delegate)
    yield* received(live, prompts.child)
    const child = yield* waitFor(
      "spawned child",
      sessions
        .children(parent.id)
        .pipe(Effect.map((page) => page.data.find((entry) => entry.parentThreadId === parent.id))),
    )
    expect(child.id).not.toBe(parent.id)
    expect(child.parentThreadId).toBe(parent.id)
    const descendants = yield* sessions.descendants(parent.id)
    expect(descendants.data.map((entry) => entry.id)).toContain(child.id)
    const initial = yield* waitFor(
      "initial child turn",
      sessions
        .listTurns(child.id)
        .pipe(Effect.map((page) => page.data.find((turn) => turn.status === "inProgress"))),
    )
    yield* sessions.interruptTurn(child.id, initial.id)
    const ready = yield* idle(sessions, child.id)
    expect(ready.canAcceptDirectInput).toBe(true)

    yield* sessions.interruptTurn(parent.id, active.id)
    yield* idle(sessions, parent.id)
    const scope = yield* rootAgentScope(sessions, parent.id)
    expect((yield* availableAgents(sessions, scope)).map((item) => item.id)).toContain(child.id)
    const jobs = yield* openAgentJobs(scope)
    // Interrupting a turn leaves this child loaded. It needs no thread/resume.
    const alreadyLoaded = yield* Effect.flip(jobs.resumeAgent(child.id))
    expect(alreadyLoaded.reason).toBe("Unavailable")
    const job = yield* jobs.dispatch("one", child.id, prompts.job)
    expect(job.agentId).toBe(child.id)
    expect(job.status).toBe("inProgress")
    yield* received(live, prompts.job)
    expect(job.turnId).toBe(yield* jobs.steer("one", "more"))
    expect((yield* jobs.interrupt("one")).status).toBe("interrupting")
    yield* idle(sessions, child.id)
    const result = yield* jobs.reconcile("one")
    expect(result.turnId).toBe(job.turnId)
    expect(result.status).toBe("interrupted")
    const second = yield* jobs.dispatch("two", child.id, prompts.finish)
    yield* received(live, prompts.finish)
    yield* idle(sessions, child.id)
    const completed = yield* jobs.reconcile("two")
    expect(completed.status).toBe("completed")
    const answer = yield* agentResult(sessions, completed)
    expect(second.turnId).toBe(answer.id)
    expect(answer.items.find((item) => item.kind === "agent-message")?.text).toBe("verified result")
    expect((yield* jobs.read("one"))?.status).toBe("interrupted")
    expect((yield* sessions.read(parent.id)).status.type).toBe("idle")
    return active.id
  })

const spawnParameters = Schema.decodeUnknownSync(
  Schema.Struct({
    type: Schema.Literal("object"),
    additionalProperties: Schema.Literal(false),
    properties: Schema.Record(Schema.String, Schema.Unknown),
  }),
)

const binding = (live: Live, sessions: Service, scope: AgentScope, second: SessionThread) =>
  Effect.gen(function* () {
    expect(live.provider.spawnSchemas).toHaveLength(3)
    for (const raw of live.provider.spawnSchemas) {
      expect(Object.keys(spawnParameters(raw).properties).toSorted()).toEqual([
        "fork_context",
        "items",
        "message",
        "model",
        "reasoning_effort",
      ])
    }
    const before = yield* sessions.listTurns(second.id)
    expect(before.data).toHaveLength(1)
    expect(second.cwd).not.toBe(live.worktree)
    const worktrees = yield* openAgentWorktrees(scope).pipe(
      Effect.provideService(Worktrees, {
        execute: (request) => {
          expect(request).toEqual({
            ...scope,
            _tag: "Acquire",
            plugin: "session-test",
            agentId: second.id,
            key: "live-job",
          })
          return Effect.succeed({
            _tag: "Ready",
            cwd: live.worktree,
            branch: "fixture",
            head: "1234567",
          })
        },
      }),
    )
    expect((yield* worktrees.acquire(second.id, "live-job")).cwd).toBe(live.worktree)
    const after = yield* sessions.read(second.id)
    expect(after.cwd).toBe(live.worktree)
    expect(after.projectId ?? after.cwd).not.toBe(scope.projectId)
    expect(after.parentThreadId).toBe(scope.chatId)
    expect(after.sessionId).toBe(second.sessionId)
    expect(after.status.type).toBe("idle")
    expect((yield* sessions.listTurns(second.id)).data).toEqual(before.data)
  })

const provision = (live: Live, sessions: Service) =>
  Effect.gen(function* () {
    const parent = yield* sessions.create({ cwd: live.cwd })
    const scope = yield* rootAgentScope(sessions, parent.id)
    const jobs = yield* openAgentJobs(scope)
    yield* sessions.requireDelegation(parent.id)
    expect(
      (yield* Effect.flip(sessions.startTurn(parent.id, "parent should never run")))._tag,
    ).toBe("SessionError")
    const child = yield* jobs.spawnAgent("create")
    expect(child.parentThreadId).toBe(parent.id)
    expect(child.forkedFromId).toBeNull()
    expect(child.status.type).toBe("idle")
    expect((yield* jobs.spawnAgent("create")).id).toBe(child.id)
    const second = yield* jobs.spawnAgent("another")
    expect(second.id).not.toBe(child.id)
    expect((yield* sessions.children(parent.id)).data).toHaveLength(2)
    yield* binding(live, sessions, scope, second)
    expect((yield* jobs.spawnAgent("another")).id).toBe(second.id)
    expect((yield* sessions.read(parent.id)).cwd).toBe(parent.cwd)
    expect((yield* sessions.read(child.id)).cwd).toBe(child.cwd)
    const sent = yield* jobs.dispatch("child-only", second.id, prompts.finish)
    expect(sent.agentId).toBe(second.id)
    const result = yield* waitFor(
      "delegated result",
      jobs
        .reconcile("child-only")
        .pipe(Effect.map((job) => (job.status === "inProgress" ? undefined : job))),
    )
    expect(result.status).toBe("completed")
    expect(result.turnId).toBe(sent.turnId)
    expect((yield* sessions.read(second.id)).cwd).toBe(live.worktree)
    const answer = yield* agentResult(sessions, result)
    expect(answer.items.find((item) => item.kind === "user-message")?.text).toBe(prompts.finish)
    expect(answer.items.find((item) => item.kind === "agent-message")?.text).toBe("verified result")
    const sibling = yield* sessions.listTurns(child.id, { itemsView: "full" })
    expect(JSON.stringify(sibling.data)).not.toContain(prompts.finish)
    const history = yield* sessions.listTurns(parent.id, { itemsView: "full" })
    expect(JSON.stringify(history.data)).not.toContain(prompts.finish)
    expect(
      history.data
        .flatMap((t) => t.items)
        .filter((item) => item.kind === "agent-call" && item.tool === "spawnAgent"),
    ).toHaveLength(2)
  })

const verify = Effect.gen(function* () {
  const live = yield* liveServer
  const sessions = makeSessions(live.server)
  const chat = makeSessionWorkflow(live.server)
  expect(live.version).toBeTruthy()
  yield* Effect.logInfo("Session contract on " + live.version)
  expect((yield* sessions.collaborationModes).length).toBeGreaterThan(0)
  const parent = yield* sessions.create({ cwd: live.cwd })
  expect((yield* sessions.loaded()).data).toContain(parent.id)
  expect((yield* sessions.read(parent.id)).parentThreadId).toBeNull()
  yield* sessions.list({ cwd: live.cwd })
  expect((yield* sessions.children(parent.id)).data).toHaveLength(0)
  expect((yield* sessions.descendants(parent.id)).data).toHaveLength(0)
  const events: string[] = []
  const usage = new Map<string, SessionTokenCounts>()
  yield* sessions.onEvent((event) => {
    if (event.kind === "token-usage" && event.threadId === parent.id) {
      usage.set(event.turnId, event.last)
    }
    if (event.kind === "turn-completed" && event.turn.status === "interrupted") {
      events.push(event.threadId)
    }
  })
  yield* workflow(live, sessions, parent, chat.forChat(parent.id)).pipe(
    Effect.provideService(Sessions, sessions),
  )
  const turnId = yield* delegation(live, sessions, parent).pipe(
    Effect.tap(() => Effect.scoped(provision(live, sessions))),
    Effect.provideService(Sessions, sessions),
    Effect.provideService(Storage, fakeStorage()),
    Effect.provideService(PluginContext, {
      id: "session-test",
      name: "Test",
      publish: () => Effect.void,
    }),
  )
  expect(events).toContain(parent.id)
  expect(usage.get(turnId)).toMatchObject({ inputTokens: 10, outputTokens: 2, totalTokens: 12 })
})

// Only bun run test:session-live starts a CLI or binds a socket.
test.skipIf(!enabled)(
  "Codex CLI sessions, review and a real subagent with a loopback provider",
  async () => {
    await Effect.runPromise(verify.pipe(Effect.timeout("75 seconds"), Effect.scoped))
  },
  90_000,
)

// Same official server and thread, two clients. No filesystem operation is requested.
const reservationBoundary = (live: Live, id: string) =>
  Effect.gen(function* () {
    const owner = makeSessions(live.server)
    const other = makeSessions(live.server)
    const before = live.provider.requests()
    yield* owner.requireDelegation(id)
    expect((yield* owner.protection(id)).status).toBe("blocked")
    expect((yield* owner.createProtected(id)).status).toBe("blocked")
    expect(owner.spawnChild).toBeUndefined()
    yield* Effect.flip(owner.startTurn(id, prompts.start))
    yield* Effect.flip(owner.requestAgent(id))
    expect(live.provider.requests()).toBe(before)
    const turn = yield* other.startTurn(id, prompts.finish)
    yield* received(live, prompts.finish)
    yield* idle(owner, id)
    const completed = yield* waitFor(
      "ordinary turn on another host",
      owner.listTurns(id, { itemsView: "full" }).pipe(
        Effect.map(({ data }) =>
          data.find((item) => item.id === turn.id && item.status === "completed"),
        ),
        // A first turn may not have a persisted history yet.
        Effect.catchIf(
          (error) => error.reason === "unavailable",
          () => Effect.succeed(null),
        ),
      ),
    )
    expect(completed.items.find((item) => item.kind === "agent-message")?.text).toBe(
      "verified result",
    )
    expect(live.provider.requests()).toBeGreaterThan(before)
    expect(live.provider.received(prompts.start)).toBe(false)
    return turn.id
  })

const verifyBoundary = Effect.gen(function* () {
  const profile = yield* liveProfile
  const { id, turnId } = yield* Effect.scoped(
    Effect.gen(function* () {
      const live = yield* connectProfile(profile)
      const parent = yield* makeSessions(live.server).create({ cwd: live.cwd })
      return { id: parent.id, turnId: yield* reservationBoundary(live, parent.id) }
    }),
  )
  const fresh = yield* connectProfile(profile)
  const resumed = yield* makeSessions(fresh.server).resume(id, { excludeTurns: true })
  expect(resumed.thread.id).toBe(id)
  expect(yield* reservationBoundary(fresh, id)).not.toBe(turnId)
})

test.skipIf(!enabled)(
  "a local reservation never proves cross-host protection, including after cold resume",
  async () => {
    await Effect.runPromise(verifyBoundary.pipe(Effect.timeout("45 seconds"), Effect.scoped))
  },
  50000,
)

test.skipIf(!enabled || Bun.env["OS"] !== "Windows_NT")(
  "official PreToolUse blocks parent read and write commands across restart and admits native delegation",
  async () => {
    await Effect.runPromise(verifyParentHooks.pipe(Effect.timeout("40 seconds"), Effect.scoped))
  },
  50000,
)
// The session-local guard exists for Windows and macOS. Linux has no verified desktop build.
const guardPlatform = Bun.env["OS"] === "Windows_NT" || navigator.platform === "MacIntel"
test.skipIf(!enabled || !guardPlatform)(
  "scoped PreToolUse isolates one parent and permits child writes only in the allocated checkout",
  async () => {
    await Effect.runPromise(verifyThreadGuard.pipe(Effect.timeout("55 seconds"), Effect.scoped))
  },
  65000,
)
