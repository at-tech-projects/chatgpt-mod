import { expect, test } from "bun:test"

import {
  availableAgents,
  agentResult,
  findSessionTurn,
  resumeAgent,
  interruptActiveTurn,
  Sessions,
  type SessionThread,
  SessionError,
} from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { fixture, scope, thread, turn } from "../fixtures/agent-fixture.ts"

test("review interruption follows the root id and never interrupts a different active turn", async () => {
  const calls: string[] = []
  const { service } = makeTestSessions({
    listTurns: () =>
      Effect.succeed({
        data: [
          { ...turn, id: "latest" },
          { ...turn, id: "worker", rootTurnId: "review" },
        ],
        nextCursor: null,
        backwardsCursor: null,
      }),
    interruptTurn: (chatId, id) =>
      Effect.sync(() => {
        calls.push(`${chatId}/${id}`)
      }),
  })
  const stop = (rootTurnId: string) =>
    Effect.runPromise(
      interruptActiveTurn({ chatId: "A", rootTurnId }).pipe(
        Effect.provideService(Sessions, service),
      ),
    )
  expect(await stop("other")).toBe(false)
  expect(await stop("review")).toBe(true)
  expect(calls).toEqual(["A/worker"])
})
const unloaded: SessionThread = {
  ...thread("agent"),
  status: { type: "notLoaded" },
  canAcceptDirectInput: null,
}

const resumed = (agent: SessionThread) => ({
  thread: agent,
  turnsBackwardsCursor: null,
  itemsBackwardsCursor: null,
  collaborationMode: null,
})

test("after restart only an explicit resume can reload a verified child, without sending a task", () => {
  const trace: string[] = []
  let agent = unloaded
  const { open, calls } = fixture({}, false, {
    read: (id) => {
      trace.push("read " + id)
      return Effect.succeed(id === "parent" ? thread(id) : agent)
    },
    resume: (id, options) => {
      trace.push("resume " + id)
      expect(options).toEqual({ excludeTurns: true })
      agent = thread(id)
      return Effect.succeed(resumed(agent))
    },
  })
  const jobs = open()
  const task = jobs.dispatch("one", "agent", "run")
  expect(Effect.runSync(Effect.flip(task))).toMatchObject({ reason: "Unavailable" })
  expect(Effect.runSync(jobs.read("one"))).toBeUndefined()
  expect(Effect.runSync(jobs.resumeAgent("agent"))).toEqual(thread("agent"))
  expect(trace).toEqual([
    "read parent",
    "read agent",
    "read parent",
    "read agent",
    "resume agent",
    "read parent",
    "read agent",
  ])
  expect(calls).toEqual([])
  expect(Effect.runSync(jobs.read("one"))).toBeUndefined()
  expect(Effect.runSync(task).turnId).toBe("turn")
  expect(calls).toEqual(["send agent"])
})

test("no resume for an ambiguous lineage, wrong project, loaded or unavailable worker", () => {
  const parent = thread("parent")
  const invalid: readonly Partial<SessionThread>[] = [
    { id: "another" },
    { parentThreadId: null, sessionId: parent.sessionId },
    { parentThreadId: "sibling" },
    { forkedFromId: "parent" },
    { attachedToThreadId: "parent" },
    { projectId: "other" },
    { ephemeral: true },
    { canAcceptDirectInput: false },
    { status: { type: "idle" } },
    { status: { type: "active", activeFlags: [] } },
    { status: { type: "systemError" } },
  ]
  for (const patch of invalid) {
    const { service } = makeTestSessions({
      read: (id) => Effect.succeed(id === "parent" ? parent : { ...unloaded, ...patch }),
      resume: () => Effect.die("unexpected resume"),
    })
    expect(Effect.runSync(Effect.flip(resumeAgent(service, scope, "agent")))._tag).toBe(
      "AgentJobError",
    )
  }
})

test("the parent must still be the idle root in the captured project before any resume", () => {
  const invalid: readonly Partial<SessionThread>[] = [
    { id: "another" },
    { projectId: "another" },
    { parentThreadId: "agent" },
    { status: { type: "active", activeFlags: [] } },
  ]
  for (const patch of invalid) {
    const { service } = makeTestSessions({
      read: (id) => Effect.succeed(id === "parent" ? { ...thread(id), ...patch } : unloaded),
      resume: () => Effect.die("unexpected resume"),
    })
    expect(Effect.runSync(Effect.flip(resumeAgent(service, scope, "agent")))._tag).toBe(
      "AgentJobError",
    )
  }
})

test("a lost resume response is unconfirmed and is never retried", () => {
  let attempts = 0
  const { service } = makeTestSessions({
    read: (id) => Effect.succeed(id === "parent" ? thread(id) : unloaded),
    resume: () => {
      attempts++
      return Effect.fail(new SessionError({ reason: "unavailable", message: "offline" }))
    },
  })
  expect(Effect.runSync(Effect.flip(resumeAgent(service, scope, "agent"))).reason).toBe(
    "Unconfirmed",
  )
  expect(attempts).toBe(1)
})

test("resume checks the receipt and freshly reads both sides before declaring the child ready", () => {
  const parent = thread("parent")
  const agent = thread("agent")
  const other = { ...agent, parentThreadId: "other" }
  const check = (receipt: SessionThread, root: SessionThread, child: SessionThread) => {
    let attempts = 0
    const { service } = makeTestSessions({
      read: (id) => {
        if (attempts === 0) return Effect.succeed(id === "parent" ? parent : unloaded)
        return Effect.succeed(id === "parent" ? root : child)
      },
      resume: () => {
        attempts++
        return Effect.succeed(resumed(receipt))
      },
    })
    const error = Effect.runSync(Effect.flip(resumeAgent(service, scope, "agent")))
    expect(attempts).toBe(1)
    return error.reason
  }
  expect(check(other, parent, agent)).toBe("WrongScope")
  expect(check({ ...agent, cwd: "/changed" }, parent, agent)).toBe("WrongScope")
  expect(check(agent, parent, { ...agent, cwd: "/changed" })).toBe("WrongScope")
  expect(check(agent, parent, { ...agent, sessionId: "other" })).toBe("WrongScope")
  expect(check(agent, parent, other)).toBe("WrongScope")
  expect(check(agent, { ...parent, projectId: "changed" }, agent)).toBe("WrongScope")
  expect(check(agent, parent, unloaded)).toBe("Unavailable")
  expect(check(agent, parent, { ...agent, canAcceptDirectInput: false })).toBe("Unavailable")
})

test("the roster pages verified children and rejects repeated cursors", async () => {
  const { service } = makeTestSessions({
    read: (id) => Effect.succeed(thread(id)),
    children: (id, opts) =>
      Effect.succeed({
        data: [
          thread(id),
          thread("one"),
          { ...thread("other"), parentThreadId: "B" },
          ...(opts?.cursor === "page"
            ? [
                thread("two"),
                unloaded,
                { ...unloaded, id: "temporary", ephemeral: true },
                { ...unloaded, id: "blocked", canAcceptDirectInput: false },
                { ...unloaded, id: "wrong-parent", parentThreadId: "other" },
                { ...unloaded, id: "wrong-project", projectId: "other" },
                { ...unloaded, id: "fork", forkedFromId: "parent" },
                { ...unloaded, id: "attached", attachedToThreadId: "parent" },
              ]
            : []),
        ],
        nextCursor: opts?.cursor === "page" ? null : "page",
        backwardsCursor: null,
      }),
  })
  expect(
    (await Effect.runPromise(availableAgents(service, scope))).map((agent) => agent.id),
  ).toEqual(["one", "two"])
  const all = await Effect.runPromise(availableAgents(service, scope, { includeUnloaded: true }))
  expect(all.map((agent) => agent.id)).toEqual(["one", "two", "agent"])
  const broken = { ...service, children: () => service.children("parent") }
  expect((await Effect.runPromise(Effect.flip(availableAgents(broken, scope)))).reason).toBe(
    "Unconfirmed",
  )
})

test("a summary is resolved to the full result of the recorded turn, never to the newest one", async () => {
  const completed = { ...turn, status: "completed" as const }
  const { service } = makeTestSessions({
    listTurns: (_, options) =>
      Effect.succeed({
        data: options?.cursor === "previous" ? [completed] : [{ ...completed, id: "next" }],
        nextCursor: options?.cursor === "previous" ? null : "previous",
        backwardsCursor: null,
      }),
  })
  const claim = {
    id: "one",
    parentId: "parent",
    agentId: "worker",
    turnId: turn.id,
    status: "completed" as const,
  }
  expect(
    await Effect.runPromise(agentResult(service, claim, { ...completed, itemsView: "summary" })),
  ).toEqual(completed)
  expect(
    (await Effect.runPromise(Effect.flip(agentResult(service, { ...claim, turnId: "missing" }))))
      .reason,
  ).toBe("Unconfirmed")
})

test("turn lookup stops when a server cycles through history, even on empty pages", async () => {
  const seen: (string | null)[] = []
  const { service } = makeTestSessions({
    listTurns: (_, options) => {
      seen.push(options?.cursor ?? null)
      return Effect.succeed({ data: [], nextCursor: "loop", backwardsCursor: null })
    },
  })
  const failure = await Effect.runPromise(Effect.flip(findSessionTurn(service, "worker", "old")))
  expect(failure.reason).toBe("incompatible")
  expect(seen).toEqual([null, "loop"])
})

test("a claim survives restart and never sends the task to the parent", async () => {
  const { calls, open } = fixture()
  await Effect.runPromise(open().dispatch("one", "agent", "task"))
  const jobs = open()
  expect((await Effect.runPromise(jobs.dispatch("one", "agent", "task"))).turnId).toBe("turn")
  await Effect.runPromise(jobs.steer("one", "more"))
  expect((await Effect.runPromise(jobs.interrupt("one"))).status).toBe("interrupting")
  expect(
    (await Effect.runPromise(jobs.observe("one", "agent", { ...turn, status: "interrupted" })))
      .status,
  ).toBe("interrupted")
  expect(calls).toEqual(["send agent", "steer agent turn", "stop agent turn"])
})

test("wrong ancestry, read-only children, forks and unrelated projects cannot be delegated to", async () => {
  const cases = [
    { parentThreadId: null, forkedFromId: "parent" },
    { parentThreadId: "B" },
    { projectId: "B" },
    { canAcceptDirectInput: null },
    { canAcceptDirectInput: false },
  ]
  await Promise.all(
    cases.map(async (patch) => {
      const { calls, open } = fixture(patch)
      await Effect.runPromise(Effect.flip(open().dispatch("task", "agent", "run")))
      await Effect.runPromise(Effect.flip(open().dispatch("task", "parent", "run")))
      expect(calls).toEqual([])
    }),
  )
})

test("recovery after a lost response never issues a second turn", async () => {
  const { calls, open } = fixture({}, true)
  const dispatch = () => Effect.runPromise(Effect.flip(open().dispatch("one", "agent", "task")))
  expect((await dispatch())._tag).toBe("AgentJobError")
  expect((await dispatch())._tag).toBe("AgentJobError")
  expect(calls).toEqual(["send agent"])
  expect((await Effect.runPromise(open().read("one")))?.status).toBe("dispatching")
})

test("an incomplete history cannot permanently interrupt a live child", async () => {
  let live = false
  const { open, calls } = fixture({}, false, {
    listTurns: () =>
      Effect.succeed({
        data: [
          {
            ...turn,
            startedAt: 42,
            status: live ? ("interrupted" as const) : ("completed" as const),
          },
        ],
        nextCursor: null,
        backwardsCursor: null,
      }),
  })
  const jobs = open()
  await Effect.runPromise(jobs.dispatch("one", "agent", "task"))
  live = true
  expect((await Effect.runPromise(jobs.reconcile("one"))).status).toBe("inProgress")
  live = false
  expect((await Effect.runPromise(jobs.reconcile("one"))).status).toBe("completed")
  expect(calls).toEqual(["send agent"])
})

test("two windows claim one job, stale events are ignored, and reconciliation uses the right turn", async () => {
  const { calls, open } = fixture()
  const jobs = open()
  await Effect.runPromise(
    Effect.all(
      [
        Effect.exit(jobs.dispatch("one", "agent", "task")),
        Effect.exit(open().dispatch("one", "agent", "task")),
      ],
      { concurrency: "unbounded" },
    ),
  )
  expect(calls).toEqual(["send agent"])
  await Effect.runPromise(Effect.flip(jobs.observe("one", "other", { ...turn, status: "failed" })))
  await Effect.runPromise(
    Effect.flip(jobs.observe("one", "agent", { ...turn, id: "old", status: "failed" })),
  )
  expect((await Effect.runPromise(jobs.read("one")))?.status).toBe("inProgress")
  expect((await Effect.runPromise(jobs.reconcile("one"))).status).toBe("completed")
})
