import { Effect, Schema, type Semaphore } from "effect"

import { Id } from "../agents/agent-scope.ts"
import {
  type Action,
  AgentRequestOptions,
  type GuardOperation,
  parseGuardOptions,
  Result,
  type SessionProtection,
} from "./guard-options.ts"
import { SessionError, type Sessions } from "./sessions.ts"

type Service = Sessions["Service"]
type Check = "protection" | "createProtected" | "createGuarded" | "resumeGuarded" | "recycleGuarded"
// The selected level constrains the next check. It never authorizes a send by itself.
export type Reservation = {
  owners: number
  level?: SessionProtection["status"]
  checks: Semaphore.Semaphore
  // Agent requests between the proof and the host's reply. A reload waits for zero.
  provisioning: number
}

export const failure = (reason: SessionError["reason"], message: string) =>
  Effect.fail(new SessionError({ reason, message }))

export const refused = failure("invalid", "Opération interdite sur le parent réservé.")

const matchesLevel = (method: Check, status: SessionProtection["status"]) =>
  method === "protection" ||
  status === "blocked" ||
  status === (method === "createProtected" ? "protected" : "guarded")

// Keep only in-flight identities. An older success must not supersede a refusal or a failed check.
export const checks = (service: Service, reservations: Map<string, Reservation>) => {
  const pending = new Map<string, symbol>()
  const revoke = (id: string) => {
    pending.delete(id)
  }
  const check =
    (method: Check, strict = true): GuardOperation =>
    (id, options) =>
      Effect.suspend(() => {
        if (!Schema.is(Id)(id)) return failure("invalid", "Invalid chat id")
        const operation: GuardOperation | undefined = service[method]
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

const decodeRequest = Schema.decodeUnknownEffect(Schema.UndefinedOr(AgentRequestOptions), {
  onExcessProperty: "error",
})
export const requestOptions = (options: unknown) =>
  decodeRequest(options).pipe(
    Effect.mapError(
      () => new SessionError({ reason: "invalid", message: "Invalid agent request options" }),
    ),
  )

/** Count an agent request of this reservation until the host replies. */
export const inFlight = <A>(reservation: Reservation | undefined, send: Action<A>) => {
  if (!reservation) return send
  reservation.provisioning++
  return send.pipe(
    Effect.ensuring(
      Effect.sync(() => {
        reservation.provisioning--
      }),
    ),
  )
}

// Only a reserved root confirmed as guarded, without an agent request in flight in this host.
// The strict check blocks new requests until the host confirms the guard again.
export const recycling =
  (reservations: Map<string, Reservation>, check: ReturnType<typeof checks>["check"]) =>
  (id: string) =>
    Effect.suspend(() => {
      if (!Schema.is(Id)(id)) return failure("invalid", "Invalid chat id")
      const current = reservations.get(id)
      if (current?.level !== "guarded") return refused
      if (current.provisioning > 0)
        return failure("unavailable", "Demande d’agent en cours. Rechargement reporté.")
      // A failed or blocked reload must not keep the reservation blocked. The host decides again.
      const recheck = check("protection")(id).pipe(Effect.ignore)
      return check("recycleGuarded")(id).pipe(
        Effect.tapError(() => recheck),
        Effect.tap((proof) => (proof.status === "guarded" ? Effect.void : recheck)),
      )
    })
