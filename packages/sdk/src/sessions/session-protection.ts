import { Effect, Schema, Semaphore } from "effect"

import { Id } from "../agents/agent-scope.ts"
import {
  type Action,
  type AgentRequestOptions,
  Result,
  type SessionProtection,
  type WorktreeTurn,
} from "./guard-options.ts"
import { checkDiscussion, checkTarget } from "./guard-target.ts"
import {
  checks,
  requestOptions,
  failure,
  inFlight,
  recycling,
  refused,
  type Reservation,
} from "./protection-checks.ts"
import type { SessionError, Sessions } from "./sessions.ts"

type Service = Sessions["Service"]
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
            provisioning: 0,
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

interface Provisioners {
  readonly provisionWithoutParentTurn?: Service["requestAgent"] | undefined
  readonly guardedProvision?: Service["requestAgent"] | undefined
}

const reservedActions = (
  service: Service,
  reservations: Map<string, Reservation>,
  protection: Service["protection"],
  { provisionWithoutParentTurn, guardedProvision }: Provisioners,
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
  const provision = (id: string, options?: AgentRequestOptions) =>
    Effect.suspend(() =>
      inFlight(
        reservations.get(id),
        reserved(id, (status) => {
          if (status === "guarded" && service.createGuarded && guardedProvision)
            return guardedProvision(id, options)
          return status === "protected" && provisionWithoutParentTurn && !service.spawnChild
            ? provisionWithoutParentTurn(id, options)
            : refused
        }),
      ),
    )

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
  const provisioners = { provisionWithoutParentTurn, guardedProvision }
  const { worktree, provision } = reservedActions(service, reservations, inspect, provisioners)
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
    ...(service.recycleGuarded && { recycleGuarded: recycling(reservations, check) }),
    ...(write && { startWorktreeTurn: worktree(write, false) }),
    ...(read && { startReadOnlyWorktreeTurn: worktree(read, true) }),
    requireDelegation: reserve(service, reservations, revoke),
    ...(discussion && {
      startGuardedDiscussion: checkDiscussion(discussion, (id) => reservations.has(id)),
    }),
    startTurn: (id, text, options) => guard(id, () => service.startTurn(id, text, options)),
    steerTurn: (id, turnId, text) => guard(id, () => service.steerTurn(id, turnId, text)),
    // Capture the reservation when the request is built, like the other sends.
    requestAgent: (id, options) =>
      Effect.andThen(
        requestOptions(options),
        guard(id, () => service.requestAgent(id, options), provision(id, options)),
      ),
    resume: (id, options) =>
      Effect.andThen(
        Effect.sync(() => {
          revoke(id)
        }),
        guard(id, () => service.resume(id, options)),
      ),
  }
}
