import { expect, test } from "bun:test"

import { AGENT_PROVISION_PROMPT } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { RememberCoordination, SaveDispatch } from "../../src/sessions/coordination-models.ts"
import { localGuards } from "../../src/sessions/guard-config.ts"
import { receiptOf, withGuardRecovery } from "../../src/sessions/guard-recovery.ts"
import { fixture, parent, source, turn, userModel, v1, v2 } from "./guard-fixture.ts"
import { fixture as recovery, provisioned, turn as recorded } from "./recovery-fixture.ts"

const fallback = { model: "fallback", hidden: false, multiAgentVersion: "v1" }
const failedEarly = (id: string) => ({
  ...turn,
  id,
  status: "failed",
  error: { message: "tool result requires a non-empty string call_id" },
  items: [
    {
      type: "functionCallOutput",
      id: "fco_" + id,
      name: "codex_mod_dispatch",
      namespace: null,
      output: AGENT_PROVISION_PROMPT,
    },
  ],
})

type Setup = ReturnType<typeof fixture>
const setup = (coordination?: string) => {
  const receipts = new Map([[parent.id, coordination === undefined ? {} : { coordination }]])
  const result = fixture(source.cwd, localGuards.windows, receipts)
  result.state.catalog.set("", { data: [v2, v1, fallback], nextCursor: null })
  return result
}

const request = ({ service }: Setup, options?: { readonly coordinationModel?: string }) => {
  const remembered: string[] = []
  const saved: unknown[] = []
  const run = Effect.scoped(
    Effect.gen(function* () {
      if (!service.createGuarded) throw new Error("Missing guard")
      yield* service.createGuarded(source.id)
      yield* service.requireDelegation(parent.id)
      yield* service.protection(parent.id)
      return yield* service.requestAgent(parent.id, options)
    }),
  ).pipe(
    Effect.provideService(RememberCoordination, (_, model) =>
      Effect.sync(() => {
        remembered.push(model)
      }),
    ),
    Effect.provideService(SaveDispatch, (_, dispatch) =>
      Effect.sync(() => {
        saved.push(dispatch)
      }),
    ),
  )
  return { run, remembered, saved }
}

const started = Schema.decodeUnknownSync(Schema.Struct({ model: Schema.String }))
const models = ({ sent }: Setup) => sent("turn/start").map((params) => started(params).model)

test("a provider error before any output is renewed once with the next v1 model, then remembered", async () => {
  const current = setup()
  current.state.replies.push({ turn: { ...turn, id: "T1" } }, { turn: { ...turn, id: "T2" } })
  current.state.history.set("T1", failedEarly("T1"))
  const { run, remembered, saved } = request(current)
  expect((await Effect.runPromise(run)).id).toBe("T2")
  expect(models(current)).toEqual([v1.model, fallback.model])
  expect(remembered).toEqual([fallback.model])
  expect(saved).toEqual([{ turnId: "T2", workModel: userModel, coordinationModel: fallback.model }])
  // The work model is restored after each dispatch.
  expect(current.sent("thread/settings/update")).toEqual([
    { threadId: parent.id, model: userModel },
    { threadId: parent.id, model: userModel },
  ])
})

test("a turn that produced output, a second failure or an explicit model never falls back twice", async () => {
  const proceeding = setup()
  const first = request(proceeding)
  await Effect.runPromise(first.run)
  expect(models(proceeding)).toEqual([v1.model])
  expect(first.remembered).toEqual([])

  const both = setup()
  both.state.replies.push({ turn: { ...turn, id: "T1" } }, { turn: { ...turn, id: "T2" } })
  both.state.history.set("T1", failedEarly("T1")).set("T2", failedEarly("T2"))
  const twice = request(both)
  expect((await Effect.runPromise(twice.run)).id).toBe("T2")
  expect(models(both)).toEqual([v1.model, fallback.model])
  expect(twice.remembered).toEqual([])

  const chosen = setup()
  chosen.state.history.set("T", failedEarly("T"))
  await Effect.runPromise(request(chosen, { coordinationModel: fallback.model }).run)
  expect(models(chosen)).toEqual([fallback.model])
})

test("a remembered model is used first, a missing explicit model sends nothing", async () => {
  const remembered = setup(fallback.model)
  await Effect.runPromise(request(remembered).run)
  expect(models(remembered)).toEqual([fallback.model])
  const proof = await Effect.runPromise(remembered.service.protection(parent.id))
  expect(proof.reason).toContain("La coordination utilise " + fallback.model)

  const missing = setup()
  const error = await Effect.runPromise(
    Effect.flip(request(missing, { coordinationModel: "retired" }).run),
  )
  expect(error.message).toContain("n’est plus disponible")
  expect(missing.sent("turn/start")).toEqual([])
  const list = missing.service.listCoordinationModels
  if (!list) throw new Error("Missing catalog")
  expect(await Effect.runPromise(list)).toEqual([v1.model, fallback.model])
})

test("a root left in systemError by a failed turn keeps its guard and accepts the next request", async () => {
  const current = setup()
  const { service, state } = current
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        if (!service.createGuarded) throw new Error("Missing guard")
        yield* service.createGuarded(source.id)
        state.parent.status = { type: "systemError" }
        yield* service.requireDelegation(parent.id)
        expect((yield* service.protection(parent.id)).status).toBe("guarded")
        yield* service.requestAgent(parent.id)
      }),
    ),
  )
  expect(models(current)).toEqual([v1.model])
})

test("the model that worked is kept in the private receipt of this parent only", async () => {
  const storage = provisioned()
  const next = recovery()
  next.state.cold = false
  const remember = (target: typeof next.parent) =>
    Effect.flatMap(RememberCoordination, (save) => save(target, fallback.model))
  const sessions = withGuardRecovery(
    {
      ...next.service,
      requestAgent: () =>
        remember(next.parent).pipe(
          Effect.andThen(remember({ ...next.parent, id: "other", sessionId: "other" })),
          Effect.as(recorded),
        ),
    },
    storage,
  )
  await Effect.runPromise(sessions.requestAgent(next.parent.id))
  const receipt = await Effect.runPromise(receiptOf(storage)(next.parent.id))
  expect(receipt?.coordination).toBe(fallback.model)
  expect(receipt?.dispatch).toBeDefined()
  expect(await Effect.runPromise(receiptOf(storage)("other"))).toBeUndefined()
})
