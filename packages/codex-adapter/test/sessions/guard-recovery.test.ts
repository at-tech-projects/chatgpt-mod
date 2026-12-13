import { expect, test } from "bun:test"

import {
  AGENT_PROVISION_PROMPT,
  openStorage,
  PluginContext,
  SessionError,
  type SessionTurn,
  Storage,
  StorageError,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { provisionAgent } from "../../src/sessions/coordination-models.ts"
import { restoreGuard, withGuardRecovery } from "../../src/sessions/guard-recovery.ts"
import { thread } from "./threads.ts"

test("restore only a cold, matching root and verify it again", async () => {
  const calls: string[] = []
  const root = { ...thread, sessionId: thread.id }
  const cold = { ...root, status: { type: "notLoaded" as const } }
  const saved = { id: cold.id, cwd: cold.cwd }
  const run = (value: typeof thread) => {
    let current = value
    const { service } = makeTestSessions({
      read: () => Effect.succeed(current),
      resumeGuarded: (id) =>
        Effect.sync(() => {
          current = root
          calls.push(id)
          return { chatId: id, status: "guarded" as const, reason: "test" }
        }),
      protection: (id) =>
        Effect.sync(() => {
          calls.push("verify " + id)
          return { chatId: id, status: "guarded" as const, reason: "test" }
        }),
    })
    return Effect.runPromise(restoreGuard(service, saved))
  }
  await run(root)
  await run({ ...cold, sessionId: "other" })
  await run({ ...cold, ephemeral: true })
  await run({ ...cold, forkedFromId: "parent" })
  await run({ ...cold, cwd: "unrelated" })
  await run({ ...cold, parentThreadId: "parent" })
  await run({ ...cold, attachedToThreadId: "other" })
  await run({ ...cold, id: "another" })
  expect(calls).toEqual([])
  await run(cold)
  expect(calls).toEqual([thread.id, "verify " + thread.id])
})

const workModel = "gpt-6.3-astra"
const coordinationModel = "gpt-5.6-luna"
const saved = {
  id: thread.id,
  cwd: thread.cwd,
  dispatch: { turnId: "T", workModel, coordinationModel },
}
type Item = SessionTurn["items"][number]
const request: Item = { kind: "agent-dispatch", id: "D" }
const created: Extract<Item, { kind: "agent-call" }> = {
  kind: "agent-call",
  id: "C",
  tool: "spawnAgent",
  status: "completed",
  senderThreadId: thread.id,
  receiverThreadIds: ["B"],
  agentsStates: {},
}
const turn: SessionTurn = {
  id: "T",
  rootTurnId: null,
  status: "completed",
  error: null,
  startedAt: 1,
  completedAt: 2,
  durationMs: 1000,
  itemsView: "full",
  items: [request, created],
}
const withCall = (change: Partial<typeof created>): SessionTurn => ({
  ...turn,
  items: [request, { ...created, ...change }],
})
const prompt: Item = { kind: "user-message", id: "U", text: AGENT_PROVISION_PROMPT }
const commentary: Item[] = [
  { kind: "reasoning", id: "R", summary: "" },
  { kind: "agent-activity", id: "A", activity: "started", agentThreadId: "B", agentPath: "/b" },
  { kind: "agent-message", id: "M", text: "Done" },
]
const fixture = () => {
  const parent = { ...thread, sessionId: thread.id, model: coordinationModel }
  const state = { cold: true, guarded: true, last: turn, updates: [] as unknown[] }
  const proof = () =>
    Effect.succeed({ chatId: parent.id, status: "guarded" as const, reason: "test" })
  const read = () =>
    Effect.succeed(state.cold ? { ...parent, status: { type: "notLoaded" as const } } : parent)
  const { service } = makeTestSessions({
    read,
    createGuarded: proof,
    resumeGuarded: () => {
      state.cold = false
      return proof()
    },
    protection: () =>
      !state.cold && state.guarded
        ? proof()
        : Effect.succeed({ chatId: parent.id, status: "blocked", reason: "lost" }),
    listTurns: (id, query) => {
      expect(id).toBe(parent.id)
      expect(query).toEqual({ sortDirection: "desc", limit: 1, itemsView: "full" })
      return Effect.succeed({ data: [state.last], nextCursor: "older", backwardsCursor: null })
    },
    updateThreadSettings: (id, patch) =>
      Effect.sync(() => {
        state.updates.push([id, patch])
      }),
    requestAgent: provisionAgent(
      {
        request: () =>
          Effect.succeed({
            data: [{ model: coordinationModel, hidden: false, multiAgentVersion: "v1" }],
            nextCursor: null,
          }),
        notifications: () => Effect.void,
        interceptRequests: () => Effect.die("unexpected"),
      },
      read,
      () => Effect.succeed(turn),
      () => Effect.succeed(true),
    ),
  })
  return { service, state, parent }
}

test("cold recovery restores the work model only for the exact last guarded dispatch, whatever the commentary", () => {
  const { service, state } = fixture()
  Effect.runSync(restoreGuard(service, saved))
  expect(state.updates).toEqual([[thread.id, { model: workModel }]])
  Effect.runSync(restoreGuard(service, saved))
  expect(state.updates).toHaveLength(1)
  const noisy = fixture()
  noisy.state.last = { ...turn, items: [...commentary, request, ...commentary, created] }
  Effect.runSync(restoreGuard(noisy.service, saved))
  expect(noisy.state.updates).toEqual([[thread.id, { model: workModel }]])
})

test("another selection, missing guard, different turn or incomplete proof never changes settings", () => {
  for (const change of [
    { model: "another" },
    { model: workModel },
    { guarded: false },
    { last: { ...turn, id: "later" } },
    { last: { ...turn, itemsView: "summary" as const } },
    { last: { ...turn, status: "failed" as const } },
    { last: { ...turn, error: "inconsistent result" } },
    {
      last: {
        ...turn,
        items: [
          { kind: "user-message" as const, id: "U", text: "codex_mod_dispatch" },
          ...turn.items.slice(1),
        ],
      },
    },
    { last: { ...turn, items: turn.items.slice(1) } },
    { last: { ...turn, items: turn.items.slice(0, 1) } },
    { last: { ...turn, items: [...turn.items, ...turn.items.slice(1)] } },
    { last: withCall({ receiverThreadIds: ["B", "C"] }) },
    { last: withCall({ receiverThreadIds: [thread.id] }) },
    { last: withCall({ receiverThreadIds: [] }) },
    { last: withCall({ senderThreadId: "B" }) },
    { last: withCall({ status: "failed" }) },
    { last: { ...turn, items: [prompt, created] } },
    { last: { ...turn, items: [...turn.items, { kind: "other" as const, id: "O", type: "x" }] } },
  ]) {
    const { service, parent, state } = fixture()
    parent.model = change.model ?? coordinationModel
    state.guarded = change.guarded ?? true
    state.last = change.last ?? turn
    Effect.runSync(restoreGuard(service, saved))
    expect(state.updates).toEqual([])
  }
})

const privateStorage = () =>
  Effect.runSync(
    openStorage({ projectId: "codex-adapter", chatId: null }).pipe(
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "adapter",
        name: "test",
        publish: () => Effect.void,
      }),
    ),
  )

const provisioned = () => {
  const storage = privateStorage()
  const first = fixture()
  first.state.cold = false
  first.parent.model = workModel
  const sessions = withGuardRecovery(first.service, storage)
  if (!sessions.createGuarded) throw new Error("Missing guard")
  expect(Effect.runSync(sessions.createGuarded("source")).status).toBe("guarded")
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* sessions.requireDelegation(thread.id)
        yield* sessions.protection(thread.id)
        yield* sessions.requestAgent(thread.id)
      }),
    ),
  )
  return storage
}

const expectRestored = (storage: ReturnType<typeof privateStorage>) => {
  const next = fixture()
  const resume = withGuardRecovery(next.service, storage).resumeGuarded
  if (!resume) throw new Error("Missing resume")
  expect(Effect.runSync(resume(thread.id)).status).toBe("guarded")
  expect(next.state.updates).toEqual([[thread.id, { model: workModel }]])
}

test("the original thread capacity survives a cold resume of the same parent", () => {
  const storage = privateStorage()
  const first = fixture()
  first.state.cold = false
  const { createGuarded } = withGuardRecovery(first.service, storage)
  if (!createGuarded) throw new Error("Missing guard")
  const options = { maxConcurrentThreads: 12 }
  expect(Effect.runSync(createGuarded("source", options)).status).toBe("guarded")
  const { service } = fixture()
  const resume = service.resumeGuarded
  if (!resume) throw new Error("Missing resume")
  const client = withGuardRecovery(
    {
      ...service,
      resumeGuarded: (id, restored) => {
        expect(restored).toEqual({ maxConcurrentThreads: 12 })
        return resume(id, restored)
      },
    },
    storage,
  )
  if (!client.resumeGuarded) throw new Error("Missing resume")
  expect(Effect.runSync(client.resumeGuarded(thread.id)).status).toBe("guarded")
})

test("the actual provisioning pair survives a fresh adapter using the same private store", () => {
  expectRestored(provisioned())
})

test("revocation during history lookup blocks the settings write on automatic and explicit resume", () => {
  for (const automatic of [true, false]) {
    const { service, state } = fixture()
    const sessions = {
      ...service,
      listTurns: (...args: Parameters<typeof service.listTurns>) => {
        state.guarded = false
        return service.listTurns(...args)
      },
    }
    if (automatic) Effect.runSync(restoreGuard(sessions, saved))
    else {
      const resume = withGuardRecovery(sessions, provisioned()).resumeGuarded
      if (!resume) throw new Error("Missing resume")
      expect(Effect.runSync(resume(thread.id))).toMatchObject({
        status: "blocked",
        chatId: thread.id,
      })
    }
    expect(state.guarded).toBe(false)
    expect(state.updates).toEqual([])
  }
})

test("a model selection during the final protection check wins over the saved model", () => {
  const { service, state, parent } = fixture()
  let historyRead = false
  const sessions = {
    ...service,
    read: (id: string) => Effect.map(service.read(id), (value) => ({ ...value })),
    listTurns: (...args: Parameters<typeof service.listTurns>) => {
      historyRead = true
      return service.listTurns(...args)
    },
    protection: (id: string) => {
      if (historyRead) parent.model = "user-change"
      return service.protection(id)
    },
  }
  Effect.runSync(restoreGuard(sessions, saved))
  expect(parent.model).toBe("user-change")
  expect(state.updates).toEqual([])
})

test("an unreadable receipt cannot be treated as an absent receipt on explicit resume", () => {
  const { service, state } = fixture()
  const { resumeGuarded } = withGuardRecovery(service, {
    ...privateStorage(),
    read: () => Effect.fail(new StorageError({ code: "Corrupt" })),
  })
  if (!resumeGuarded) throw new Error("Missing resume")
  expect(Effect.runSync(resumeGuarded(thread.id)).status).toBe("blocked")
  expect(state.cold).toBe(true)
})

test("an explicit resume cannot rebind the saved parent to another directory or session", () => {
  const storage = provisioned()
  for (const change of [{ cwd: "C:/other" }, { sessionId: "other" }]) {
    const { service, parent, state } = fixture()
    Object.assign(parent, change)
    const resume = withGuardRecovery(service, storage).resumeGuarded
    if (!resume) throw new Error("Missing resume")
    expect(Effect.runSync(resume(thread.id)).status).toBe("blocked")
    expect(state.cold).toBe(true)
    expect(state.updates).toEqual([])
  }
  expectRestored(storage)
})

test("a revoked creation or resume without a dispatch cannot replace the last recovery receipt", () => {
  const storage = provisioned()
  const { service, parent, state } = fixture()
  Object.assign(parent, { id: "other", sessionId: "other" })
  state.cold = false
  state.guarded = false
  const { createGuarded, resumeGuarded } = withGuardRecovery(service, storage)
  if (!createGuarded || !resumeGuarded) throw new Error("Missing guard")
  expect(Effect.runSync(createGuarded("source"))).toMatchObject({
    chatId: "source",
    status: "blocked",
  })
  state.cold = true
  expect(Effect.runSync(resumeGuarded("other"))).toMatchObject({
    chatId: "other",
    status: "blocked",
  })
  expect(state.updates).toEqual([])
  expectRestored(storage)
})

test("a failed check during recovery cannot return the initial guarded result", () => {
  const { service, state } = fixture()
  const error = new SessionError({ reason: "unavailable", message: "Stale protection check" })
  const { resumeGuarded } = withGuardRecovery(
    { ...service, protection: (id) => (state.cold ? service.protection(id) : Effect.fail(error)) },
    provisioned(),
  )
  if (!resumeGuarded) throw new Error("Missing resume")
  expect(Effect.runSync(Effect.flip(resumeGuarded(thread.id)))).toBe(error)
  expect(state.cold).toBe(false)
  expect(state.updates).toEqual([])
})

test("a rejected resume keeps the ordinary provisioning route closed under reservation", () => {
  const { service, state } = fixture()
  state.cold = false
  state.guarded = false
  const sessions = withGuardRecovery(service, provisioned())
  const resume = sessions.resumeGuarded
  if (!resume) throw new Error("Missing resume")
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* sessions.requireDelegation(thread.id)
        expect((yield* resume(thread.id)).status).toBe("blocked")
        expect((yield* Effect.flip(sessions.requestAgent(thread.id))).reason).toBe("invalid")
        expect((yield* Effect.flip(sessions.resume(thread.id))).reason).toBe("invalid")
      }),
    ),
  )
  expect(state.updates).toEqual([])
})

test("revocation during a settings update blocks the resume result and never retries the write", () => {
  const { service, state } = fixture()
  const { resumeGuarded } = withGuardRecovery(
    {
      ...service,
      updateThreadSettings: (id, patch) => {
        state.guarded = false
        return service.updateThreadSettings(id, patch)
      },
    },
    provisioned(),
  )
  if (!resumeGuarded) throw new Error("Missing resume")
  expect(Effect.runSync(resumeGuarded(thread.id)).status).toBe("blocked")
  expect(state.updates).toEqual([[thread.id, { model: workModel }]])
})

test("a cold resume cannot raise the thread limit without a matching receipt", () => {
  const { service, state } = fixture()
  const resume = withGuardRecovery(service, privateStorage()).resumeGuarded
  if (!resume) throw new Error("Missing resume")
  expect(Effect.runSync(resume(thread.id, { maxConcurrentThreads: 48 })).status).toBe("blocked")
  expect(state.cold).toBe(true)
})

test("saving a receipt cannot grant access after revocation", () => {
  const { service, state } = fixture()
  const storage = privateStorage()
  const sessions = withGuardRecovery(service, {
    ...storage,
    compareAndSet: (store, revision, value) => {
      state.guarded = false
      return storage.compareAndSet(store, revision, value)
    },
  })
  const resume = sessions.resumeGuarded
  if (!resume) throw new Error("Missing resume")
  expect(Effect.runSync(resume(thread.id)).status).toBe("blocked")
  expect(state.guarded).toBe(false)
  expect(state.updates).toEqual([])
})
