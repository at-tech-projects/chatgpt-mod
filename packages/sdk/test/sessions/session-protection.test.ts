import { expect, test } from "bun:test"

import { SessionError, type SessionProtection, withSessionProtection } from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Deferred, Effect, Fiber } from "effect"

import { turn } from "../fixtures/agent-fixture.ts"

const proof = (chatId: string, status: SessionProtection["status"] = "protected") =>
  Effect.succeed<SessionProtection>({ chatId, status, reason: "fixture" })

test("the double defaults to blocked and never creates an ordinary thread", () => {
  const { service } = makeTestSessions({
    create: () => Effect.die("unexpected creation"),
    fork: () => Effect.die("unexpected fork"),
    startTurn: () => Effect.die("unexpected parent turn"),
  })
  expect(Effect.runSync(service.protection("P")).status).toBe("blocked")
  expect(Effect.runSync(service.createProtected("P"))).toMatchObject({
    chatId: "P",
    status: "blocked",
  })
})

test("creation and subsequent inspection must each prove the exact target", () => {
  const { service } = makeTestSessions({
    protection: (id) => proof(id, id === "new" ? "protected" : "blocked"),
    createProtected: () => proof("new"),
  })
  const created = Effect.runSync(service.createProtected("P"))
  expect(created.chatId).toBe("new")
  expect(Effect.runSync(service.protection(created.chatId))).toEqual(created)
  expect(Effect.runSync(service.protection("P")).status).toBe("blocked")
  const invalid = makeTestSessions({
    protection: () => proof("other"),
    createProtected: (id) => proof(id),
  }).service
  for (const check of [invalid.protection, invalid.createProtected]) {
    expect(Effect.runSync(Effect.flip(check("P"))).reason).toBe("incompatible")
  }
})

test("even a protected double cannot provision through a prompt or replay a late parent send", () => {
  const sent: string[] = []
  const { service } = makeTestSessions({
    protection: (id) => proof(id),
    startTurn: (id) => {
      sent.push(id)
      return Effect.succeed(turn)
    },
    steerTurn: () => Effect.die("unexpected steering"),
  })
  const late = Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("P")
        const start = service.startTurn("P", "work")
        yield* Effect.scoped(service.requireDelegation("P"))
        expect((yield* service.protection("P")).status).toBe("protected")
        yield* Effect.flip(service.requestAgent("P"))
        yield* service.startTurn("child", "work")
        return { start, steer: service.steerTurn("P", "T", "more") }
      }),
    ),
  )
  expect(Effect.runSync(Effect.flip(late.start))).toBeInstanceOf(SessionError)
  expect(Effect.runSync(Effect.flip(late.steer))).toBeInstanceOf(SessionError)
  Effect.runSync(service.startTurn("P", "classic"))
  expect(sent).toEqual(["child", "P"])
})

test("only an explicit test provisioner with fresh proof can run during strict delegation", () => {
  const calls: string[] = []
  let status: SessionProtection["status"] = "protected"
  const { service } = makeTestSessions({
    protection: (id) => proof(id, status),
    requestAgent: (id) => {
      calls.push(id)
      return Effect.succeed(turn)
    },
    startTurn: () => Effect.die("unexpected parent turn"),
  })
  const late = Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("P")
        yield* service.protection("P")
        const request = service.requestAgent("P")
        expect(yield* request).toEqual(turn)
        status = "blocked"
        yield* Effect.flip(request)
        return { request }
      }),
    ),
  )
  status = "protected"
  expect(Effect.runSync(Effect.flip(late.request)).reason).toBe("invalid")
  expect(calls).toEqual(["P"])
})

for (const cause of ["refusal", "error", "resume"]) {
  test(`a late positive check cannot authorize provisioning after ${cause}`, async () => {
    const gate = Deferred.makeUnsafe<void>()
    let delayed = false
    const { service } = makeTestSessions({
      protection: (id) => {
        if (delayed) return Deferred.await(gate).pipe(Effect.andThen(proof(id)))
        return proof(id)
      },
      createProtected: (id) =>
        cause === "error"
          ? Effect.fail(new SessionError({ reason: "unavailable", message: "offline" }))
          : proof(id, "blocked"),
      requestAgent: () => Effect.die("stale authorization"),
    })
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* service.requireDelegation("P")
          yield* service.protection("P")
          delayed = true
          const pending = yield* service
            .requestAgent("P")
            .pipe(Effect.flip, Effect.forkChild({ startImmediately: true }))
          delayed = false
          yield* service.protection("other")
          if (cause === "resume") yield* Effect.flip(service.resume("P"))
          else yield* Effect.result(service.createProtected("P"))
          yield* Deferred.completeWith(gate, Effect.void)
          expect((yield* Fiber.join(pending)).reason).toBe("unavailable")
        }),
      ),
    )
  })
}

test("a check started before the first reservation is stale only for that parent", async () => {
  const gate = Deferred.makeUnsafe<void>()
  const { service } = makeTestSessions({
    protection: (id) => Deferred.await(gate).pipe(Effect.andThen(proof(id))),
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const pending = yield* service
          .protection("P")
          .pipe(Effect.flip, Effect.forkChild({ startImmediately: true }))
        const other = yield* service
          .protection("Q")
          .pipe(Effect.forkChild({ startImmediately: true }))
        yield* service.requireDelegation("P")
        yield* Deferred.completeWith(gate, Effect.void)
        expect((yield* Fiber.join(pending)).reason).toBe("unavailable")
        expect((yield* Fiber.join(other)).chatId).toBe("Q")
      }),
    ),
  )
})

test("a failed check or a change from protected to guarded never selects local provisioning", () => {
  let status: SessionProtection["status"] = "protected"
  const calls: string[] = []
  const { service } = makeTestSessions({
    protection: (id) => proof(id, status),
    createGuarded: () => proof("P", "guarded"),
    requestAgent: (id) => {
      calls.push(id)
      return Effect.succeed(turn)
    },
  })
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("P")
        yield* service.protection("P")
        status = "guarded"
        yield* Effect.flip(service.requestAgent("P"))
        status = "blocked"
        yield* service.protection("P")
        status = "guarded"
        yield* Effect.flip(service.requestAgent("P"))
        expect(calls).toEqual([])
        yield* service.protection("P")
        yield* service.requestAgent("P")
        expect(calls).toEqual(["P"])
      }),
    ),
  )
})

test("native creation requires this strict reservation and fresh proof for this exact parent", () => {
  const calls: string[] = []
  let allowed = true
  let target = "P"
  const service = withSessionProtection({
    ...makeTestSessions().service,
    protection: () => proof(target, allowed ? "protected" : "blocked"),
    requestAgent: () => Effect.die("unexpected coordination turn"),
    spawnChild: (id) => {
      calls.push(id)
      return Effect.succeed("child")
    },
  })
  const spawn = service.spawnChild
  if (!spawn) throw new Error("Missing native capability")
  const before = spawn("P")
  const late = Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* Effect.flip(spawn("P"))
        yield* service.requireDelegation("P")
        yield* Effect.flip(spawn("P"))
        yield* service.protection("P")
        yield* Effect.flip(before)
        yield* Effect.flip(spawn("other"))
        yield* Effect.flip(service.requestAgent("P"))
        const request = spawn("P")
        expect(yield* request).toBe("child")
        allowed = false
        yield* Effect.flip(request)
        allowed = true
        target = "other"
        expect((yield* Effect.flip(request)).reason).toBe("incompatible")
        return { request }
      }),
    ),
  )
  target = "P"
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* service.requireDelegation("P")
        yield* service.protection("P")
        yield* Effect.flip(late.request)
      }),
    ),
  )
  expect(calls).toEqual(["P"])
})

test("a native check that outlives its reservation cannot spawn on a replacement", async () => {
  const gate = Deferred.makeUnsafe<void>()
  let wait = false
  const { service } = makeTestSessions({
    protection: (id) => (wait ? Deferred.await(gate).pipe(Effect.andThen(proof(id))) : proof(id)),
    spawnChild: () => Effect.die("expired reservation"),
  })
  const spawn = service.spawnChild
  if (!spawn) throw new Error("Missing native capability")
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const pending = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* service.requireDelegation("P")
            yield* service.protection("P")
            wait = true
            return yield* spawn("P").pipe(Effect.flip, Effect.forkChild({ startImmediately: true }))
          }),
        )
        wait = false
        yield* service.requireDelegation("P")
        yield* service.protection("P")
        yield* Deferred.completeWith(gate, Effect.void)
        expect((yield* Fiber.join(pending)).reason).toBe("unavailable")
      }),
    ),
  )
})
