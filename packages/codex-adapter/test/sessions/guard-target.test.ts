import { expect, test } from "bun:test"

import { openStorage, PluginContext, Storage } from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { localGuards } from "../../src/sessions/guard-config.ts"
import { withGuardRecovery } from "../../src/sessions/guard-recovery.ts"
import { fixture, parent, tree, userModel, v1 } from "./guard-fixture.ts"
import { thread } from "./threads.ts"

const guardedSessionFlags = localGuards.windows.flags

const request = { cwd: parent.cwd, model: userModel, name: "Retrouver mon brouillon" }

test("a new-chat request starts the same guarded parent, named after the request, without a turn", () => {
  const { service, sent } = fixture()
  if (!service.createGuardedAt) throw new Error("Missing guard")
  const proof = Effect.runSync(service.createGuardedAt(request, { maxConcurrentThreads: 24 }))
  expect(proof).toMatchObject({ status: "guarded", chatId: parent.id })
  expect(proof.reason).toContain(v1.model)
  expect(sent("thread/start")[0]).toMatchObject({
    cwd: parent.cwd,
    model: userModel,
    sandbox: "read-only",
    approvalPolicy: "never",
    developerInstructions: guardedSessionFlags.developerInstructions,
    config: {
      hooks: guardedSessionFlags.config.hooks,
      agents: { default_subagent_model: userModel, max_concurrent_threads_per_session: 24 },
    },
  })
  expect(sent("thread/name/set")).toEqual([{ threadId: parent.id, name: request.name }])
  expect(sent("turn/start")).toEqual([])
})

test("an opening discussion sends user input to the guarded root, separate from dispatch", () => {
  const { service, sent } = fixture()
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        if (!service.createGuardedAt) throw new Error("Missing guard")
        const { chatId } = yield* service.createGuardedAt(request)
        if (!service.startGuardedDiscussion) throw new Error("Missing discussion")
        yield* service.startGuardedDiscussion(chatId, "Which topic?")
        yield* service.requireDelegation(chatId)
        yield* service.protection(chatId)
        yield* Effect.flip(service.startTurn(chatId, "Another turn"))
        yield* Effect.flip(service.startGuardedDiscussion(chatId, "Another turn"))
        expect(sent("thread/settings/update")).toEqual([{ threadId: parent.id, model: userModel }])
        expect(sent("turn/start")).toEqual([
          {
            threadId: parent.id,
            model: v1.model,
            input: [{ type: "text", text: "Which topic?", text_elements: [] }],
          },
        ])
      }),
    ),
  )
})

test("without a name or a model the parent keeps the coordination title and the Codex default", () => {
  const { service, sent } = fixture()
  if (!service.createGuardedAt) throw new Error("Missing guard")
  const folder = parent.cwd.replaceAll("\\", "/").toUpperCase()
  expect(Effect.runSync(service.createGuardedAt({ cwd: folder, model: null })).status).toBe(
    "guarded",
  )
  expect(sent("thread/start")[0]).toMatchObject({ cwd: folder, model: null })
  expect(sent("thread/name/set")).toEqual([
    { threadId: parent.id, name: "Coordination des agents" },
  ])
})

test("an invalid request is refused before the server, a refusal fails instead of naming a source", () => {
  const { service, state, sent } = fixture()
  const create = service.createGuardedAt
  if (!create) throw new Error("Missing guard")
  const reason = (target: Parameters<typeof create>[0]) =>
    Effect.runSync(Effect.flip(create(target))).reason
  const extra = { cwd: parent.cwd, model: null, extra: true }
  for (const target of [
    { cwd: "", model: null },
    extra,
    { cwd: parent.cwd, model: null, name: " padded " },
  ])
    expect(reason(target)).toBe("invalid")
  for (const cwd of ["project", tree]) expect(reason({ cwd, model: null })).toBe("unavailable")
  expect(sent("thread/start")).toEqual([])
  state.copies = 0
  expect(reason({ cwd: parent.cwd, model: null })).toBe("unavailable")
  expect(reason({ cwd: "C:\\Other", model: null })).toBe("unavailable")
  expect(sent("thread/name/set")).toEqual([])
  expect(sent("turn/start")).toEqual([])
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

const proof = (chatId: string) =>
  Effect.succeed({ chatId, status: "guarded" as const, reason: "test" })

test("a session started from the new-chat screen is the one restored at cold start", () => {
  const root = { ...thread, sessionId: thread.id }
  const state = { cold: false, guarded: true, resumed: [] as string[] }
  const { service } = makeTestSessions({
    read: () => Effect.succeed(state.cold ? { ...root, status: { type: "notLoaded" } } : root),
    createGuarded: proof,
    createGuardedAt: () => proof(root.id),
    resumeGuarded: (id) => {
      state.cold = false
      state.resumed.push(id)
      return proof(id)
    },
    protection: (id) =>
      state.guarded && !state.cold
        ? proof(id)
        : Effect.succeed({ chatId: id, status: "blocked" as const, reason: "lost" }),
  })
  const storage = privateStorage()
  const first = withGuardRecovery(service, storage).createGuardedAt
  if (!first) throw new Error("Missing guard")
  expect(Effect.runSync(first({ cwd: root.cwd, model: null })).chatId).toBe(root.id)
  state.cold = true
  const resume = withGuardRecovery(service, storage).resumeGuarded
  if (!resume) throw new Error("Missing resume")
  expect(Effect.runSync(resume(root.id)).status).toBe("guarded")
  expect(state.resumed).toEqual([root.id])
  state.guarded = false
  expect(Effect.runSync(Effect.flip(first({ cwd: root.cwd, model: null }))).reason).toBe(
    "unavailable",
  )
})
