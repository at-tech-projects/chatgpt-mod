import { Effect, Schema, Semaphore } from "effect"

import { Id } from "../agents/agent-scope.ts"
import {
  type Action,
  type GuardOperation,
  parseGuardOptions,
  Result,
  type SessionProtection,
  type WorktreeTurn,
} from "./guard-options.ts"
import { checkDiscussion, checkTarget } from "./guard-target.ts"
import { SessionError, type Sessions } from "./sessions.ts"

type Service = Sessions["Service"]
type Check = "protection" | "createProtected" | "createGuarded" | "resumeGuarded"
// The selected level constrains the next check. It never authorizes a send by itself.
type Reservation = {
  owners: number
  level?: SessionProtection["status"]
  checks: Semaphore.Semaphore
}

const failure = (reason: SessionError["reason"], message: string) =>
  Effect.fail(new SessionError({ reason, message }))

const refused = failure("invalid", "Opération interdite sur le parent réservé.")
const route = Symbol("provisionRoute")
type Routed = Service & {
  readonly [route]?: (id: string) => Effect.Effect<"native" | "turn" | "guarded", SessionError>
}

// Keep route selection with the reservation owner, including when a host spreads its service.
export const provisionRoute = (service: Routed, id: string) => {
  const select = service[route]
  if (select) return select(id)
  // An unwrapped service can only prove that ordinary provisioning is appropriate.
  return Effect.gen(function* () {
    const proof = yield* service.protection(id)
    if (!Schema.is(Result)(proof) || proof.chatId !== id || proof.status !== "blocked")
      return yield* refused
    return "turn" as const
  })
}

const matchesLevel = (method: Check, status: SessionProtection["status"]) =>
  method === "protection" ||
  status === "blocked" ||
  status === (method === "createProtected" ? "protected" : "guarded")

// Keep only in-flight identities. An older success must not supersede a refusal or a failed check.
const checks = (service: Service, reservations: Map<string, Reservation>) => {
  const pending = new Map<string, symbol>()
  const revoke = (id: string) => {
    pending.delete(id)
  }
  const check =
    (method: Check, strict = true): GuardOperation =>
    (id, options) =>
      Effect.suspend(() => {
        if (!Schema.is(Id)(id)) return failure("invalid", "Invalid chat id")
        const operation = service[method]
        if (!operation) return refused
        const reservation = reservations.get(id)
        if (reservation && strict) reservation.level = "blocked"
        const token = Symbol("protection")
        pending.set(id, token)
        return parseGuardOptions(options).pipe(
          Effect.mapError(
            () =>
              new SessionError({ reason: "invalid", message: "Invalid guarded session options" }),
          ),
          Effect.flatMap((parsed) => operation(id, parsed)),
          Effect.flatMap((result) => {
            if (pending.get(id) !== token || reservations.get(id) !== reservation)
              return failure("unavailable", "Stale protection check")
            if (!Schema.is(Result)(result))
              return failure("incompatible", "Invalid protection result")
            if (!matchesLevel(method, result.status))
              return failure("incompatible", "Unexpected protection level")
            const created =
              (method === "createProtected" || method === "createGuarded") &&
              result.status !== "blocked"
            if (created ? result.chatId === id : result.chatId !== id)
              return failure("incompatible", "Unexpected protection target")
            if (reservation && strict && !created) reservation.level = result.status
            return Effect.succeed(result)
          }),
          Effect.ensuring(
            Effect.sync(() => {
              if (pending.get(id) === token) revoke(id)
            }),
          ),
        )
      })
  return { check, revoke }
}

const reserve =
  (
    service: Service,
    reservations: Map<string, Reservation>,
    revoke: (id: string) => void,
  ): Service["requireDelegation"] =>
  (id) =>
    Effect.acquireRelease(
      service.requireDelegation(id).pipe(
        Effect.map(() => {
          const reservation = reservations.get(id) ?? {
            owners: 0,
            checks: Semaphore.makeUnsafe(1),
          }
          reservation.owners++
          reservations.set(id, reservation)
          return reservation
        }),
      ),
      (reservation) =>
        Effect.sync(() => {
          reservation.owners--
          if (reservation.owners === 0) {
            reservations.delete(id)
            revoke(id)
          }
        }),
    ).pipe(Effect.asVoid)

const provisioning = (
  service: Service,
  reservations: Map<string, Reservation>,
  inspect: Service["protection"],
  simulated: boolean,
) => {
  const { spawnChild } = service
  const select = (id: string) => {
    const original = reservations.get(id)
    return Effect.gen(function* () {
      const proof = yield* inspect(id)
      const current = reservations.get(id)
      if (current !== original) return yield* refused
      if (proof.status === "blocked") {
        if (current?.level !== undefined) return yield* refused
        return "turn" as const
      }
      if (proof.status === "guarded")
        return current?.level === "guarded" ? ("guarded" as const) : yield* refused
      if (!spawnChild) return simulated ? ("turn" as const) : yield* refused
      if (current?.level !== "protected") return yield* refused
      return "native" as const
    })
  }
  if (!spawnChild) return { [route]: select }
  const spawn = (id: string) => {
    const original = reservations.get(id)
    return Effect.gen(function* () {
      if (original?.level !== "protected" || reservations.get(id) !== original)
        return yield* refused
      const proof = yield* inspect(id)
      if (proof.status !== "protected" || reservations.get(id) !== original) return yield* refused
      const child = yield* spawnChild(id)
      if (!Schema.is(Id)(child) || child === id)
        return yield* failure("incompatible", "Invalid child id")
      return child
    })
  }
  return { [route]: select, spawnChild: spawn }
}

const reservedActions = (
  service: Service,
  reservations: Map<string, Reservation>,
  protection: Service["protection"],
  provisionWithoutParentTurn?: Service["requestAgent"],
  guardedProvision?: Service["requestAgent"],
) => {
  const reserved = <A>(id: string, send: (status: SessionProtection["status"]) => Action<A>) => {
    const current = reservations.get(id)
    const level = current?.level
    if (!current || level === undefined || level === "blocked") return refused
    // Serialize only the proof so siblings don't invalidate each other's in-flight checks.
    return Effect.suspend(() =>
      current.level === level && reservations.get(id) === current ? protection(id) : refused,
    ).pipe(
      Semaphore.withPermit(current.checks),
      Effect.flatMap((proof) =>
        proof.status === level && current.level === level && reservations.get(id) === current
          ? send(level)
          : refused,
      ),
    )
  }
  const provision = (id: string) =>
    reserved(id, (status) => {
      if (status === "guarded" && service.createGuarded && guardedProvision)
        return guardedProvision(id)
      return status === "protected" && provisionWithoutParentTurn && !service.spawnChild
        ? provisionWithoutParentTurn(id)
        : refused
    })

  const worktree =
    (start: WorktreeTurn, readOnly: boolean): WorktreeTurn =>
    ({ ...target }, text, options) =>
      reserved(target.chatId, (status) =>
        status === "guarded" || (readOnly && status === "protected")
          ? start(target, text, options)
          : refused,
      )

  return { worktree, provision }
}

// Capture the original reservation as well: deferred effects can outlive their scope.
const reservationGuard =
  (reservations: Map<string, Reservation>) =>
  <A>(id: string, send: () => Action<A>, strict: Action<A> = refused) => {
    const original = reservations.get(id)
    return Effect.suspend(() => {
      const current = reservations.get(id)
      if (original?.level !== undefined && original !== current) return refused
      return current?.level === undefined ? send() : strict
    })
  }

/** A strict reservation also closes the fixed prompt exception in the local delegation policy. */
export const withSessionProtection = (
  service: Service,
  provisionWithoutParentTurn?: Service["requestAgent"],
  guardedProvision?: Service["requestAgent"],
): Service => {
  const discussion = service.startGuardedDiscussion
  const reservations = new Map<string, Reservation>()
  const { check, revoke } = checks(service, reservations)
  const inspect = check("protection", false)
  const { startWorktreeTurn: write, startReadOnlyWorktreeTurn: read, createGuardedAt } = service
  const { worktree, provision } = reservedActions(
    service,
    reservations,
    inspect,
    provisionWithoutParentTurn,
    guardedProvision,
  )
  const guard = reservationGuard(reservations)
  return {
    ...service,
    ...provisioning(service, reservations, inspect, provisionWithoutParentTurn !== undefined),
    protection: check("protection"),
    createProtected: check("createProtected"),
    ...(service.createGuarded && { createGuarded: check("createGuarded") }),
    ...(createGuardedAt && {
      createGuardedAt: checkTarget(createGuardedAt, (id) => reservations.has(id)),
    }),
    ...(service.resumeGuarded && { resumeGuarded: check("resumeGuarded") }),
    ...(write && { startWorktreeTurn: worktree(write, false) }),
    ...(read && { startReadOnlyWorktreeTurn: worktree(read, true) }),
    requireDelegation: reserve(service, reservations, revoke),
    ...(discussion && {
      startGuardedDiscussion: checkDiscussion(discussion, (id) => reservations.has(id)),
    }),
    startTurn: (id, text, options) => guard(id, () => service.startTurn(id, text, options)),
    steerTurn: (id, turnId, text) => guard(id, () => service.steerTurn(id, turnId, text)),
    requestAgent: (id) => guard(id, () => service.requestAgent(id), provision(id)),
    resume: (id, options) =>
      Effect.andThen(
        Effect.sync(() => {
          revoke(id)
        }),
        guard(id, () => service.resume(id, options)),
      ),
  }
}
