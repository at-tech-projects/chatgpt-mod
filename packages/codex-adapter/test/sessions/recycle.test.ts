import { expect, test } from "bun:test"

import { Effect } from "effect"

import { localGuards } from "../../src/sessions/guard-config.ts"
import { withGuardRecovery } from "../../src/sessions/guard-recovery.ts"
import { fixture, parent, source, userModel } from "./guard-fixture.ts"
import { fixture as recoveryFixture, provisioned, workModel } from "./recovery-fixture.ts"
import { thread } from "./threads.ts"

const receipts = new Map([[parent.id, { options: { maxConcurrentThreads: 12 } }]])

const reserved = (setup: ReturnType<typeof fixture>) =>
  Effect.gen(function* () {
    const { service } = setup
    if (!service.createGuarded || !service.recycleGuarded) throw new Error("Missing reload")
    expect((yield* service.createGuarded(source.id)).status).toBe("guarded")
    yield* service.requireDelegation(parent.id)
    expect((yield* service.protection(parent.id)).status).toBe("guarded")
    return service.recycleGuarded
  })

const order = (setup: ReturnType<typeof fixture>) =>
  setup.sends.filter((method) => method === "thread/unsubscribe" || method === "thread/resume")

test("a host without the receipt of this root never offers or performs a reload", () => {
  expect(fixture().service.recycleGuarded).toBeUndefined()
  const setup = fixture(source.cwd, localGuards.windows, new Map())
  const error = Effect.runSync(
    Effect.scoped(Effect.flatMap(reserved(setup), (reload) => Effect.flip(reload(parent.id)))),
  )
  expect(error.message).toContain("non mémorisés")
  expect(setup.sent("thread/unsubscribe")).toEqual([])
  expect(setup.sent("thread/resume")).toEqual([])
})

test("a reload leaves the root, then resumes it with the full saved session flags", () => {
  const setup = fixture(source.cwd, localGuards.windows, receipts)
  setup.state.onRequest = (method) => {
    if (method === "thread/unsubscribe" || method === "thread/resume") setup.sends.push(method)
  }
  const proof = Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        const reload = yield* reserved(setup)
        const result = yield* reload(parent.id)
        // The reservation stays confirmed for the next agent request.
        yield* setup.service.requestAgent(parent.id)
        return result
      }),
    ),
  )
  expect(proof).toMatchObject({ status: "guarded", chatId: parent.id, coordinationAvailable: true })
  expect(order(setup)).toEqual(["thread/unsubscribe", "thread/resume"])
  expect(setup.sent("thread/unsubscribe")).toEqual([{ threadId: parent.id }])
  expect(setup.sent("thread/resume")[0]).toEqual({
    ...localGuards.windows.flags,
    config: {
      ...localGuards.windows.flags.config,
      agents: { default_subagent_model: userModel, max_concurrent_threads_per_session: 12 },
    },
    threadId: parent.id,
    excludeTurns: true,
  })
  expect(setup.sent("turn/start")).toHaveLength(1)
})

test("a busy or unprotected root is never left", () => {
  for (const change of ["busy", "hook"] as const) {
    const setup = fixture(source.cwd, localGuards.windows, receipts)
    const error = Effect.runSync(
      Effect.scoped(
        Effect.gen(function* () {
          const reload = yield* reserved(setup)
          if (change === "busy") setup.state.parent.status = { type: "active", activeFlags: [] }
          else setup.state.copies = 0
          return yield* Effect.flip(reload(parent.id))
        }),
      ),
    )
    expect(error.reason).toBe("unavailable")
    expect(setup.sent("thread/unsubscribe")).toEqual([])
    expect(setup.sent("thread/resume")).toEqual([])
  }
})

test("a hook lost during the reload blocks every following agent request", () => {
  const setup = fixture(source.cwd, localGuards.windows, receipts)
  const outcome = Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        const reload = yield* reserved(setup)
        setup.state.onRequest = (method) => {
          if (method === "hooks/list" && setup.sent("thread/resume").length > 0)
            setup.state.copies = 0
        }
        const proof = yield* reload(parent.id)
        const refused = yield* Effect.flip(setup.service.requestAgent(parent.id))
        return { proof, refused }
      }),
    ),
  )
  expect(outcome.proof.status).toBe("blocked")
  expect(outcome.refused.reason).toBe("invalid")
  expect(setup.sent("turn/start")).toEqual([])
})

test("an uncertain unsubscribe still resumes the root and reports the reload as unconfirmed", () => {
  const setup = fixture(source.cwd, localGuards.windows, receipts)
  setup.state.unsubscribeReply = null
  const error = Effect.runSync(
    Effect.scoped(Effect.flatMap(reserved(setup), (reload) => Effect.flip(reload(parent.id)))),
  )
  expect(error.message).toContain("Rechargement non confirmé")
  expect(setup.sent("thread/resume")).toHaveLength(1)
})

test("an unreserved root is refused before any request to the host", () => {
  const setup = fixture(source.cwd, localGuards.windows, receipts)
  const { createGuarded, recycleGuarded } = setup.service
  if (!createGuarded || !recycleGuarded) throw new Error("Missing reload")
  Effect.runSync(createGuarded(source.id))
  expect(Effect.runSync(Effect.flip(recycleGuarded(parent.id))).reason).toBe("invalid")
  expect(setup.sent("thread/unsubscribe")).toEqual([])
})

test("a reload of the saved root restores its work model, another root is reported blocked", () => {
  const storage = provisioned()
  const next = recoveryFixture()
  next.state.cold = false
  const reloaded: string[] = []
  const sessions = withGuardRecovery(
    {
      ...next.service,
      recycleGuarded: (id) =>
        Effect.sync(() => {
          reloaded.push(id)
          return { chatId: id, status: "guarded" as const, reason: "test" }
        }),
    },
    storage,
  )
  if (!sessions.recycleGuarded) throw new Error("Missing reload")
  expect(Effect.runSync(sessions.recycleGuarded(thread.id)).status).toBe("guarded")
  expect(next.state.updates).toEqual([[thread.id, { model: workModel }]])
  expect(Effect.runSync(sessions.recycleGuarded("other")).status).toBe("blocked")
  expect(reloaded).toEqual([thread.id, "other"])
  expect(next.state.updates).toHaveLength(1)
})
