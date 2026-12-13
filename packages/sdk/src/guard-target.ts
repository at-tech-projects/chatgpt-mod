import { Effect, Schema } from "effect"

import {
  type GuardTargetOperation,
  parseGuardOptions,
  parseGuardTarget,
  Result,
} from "./guard-options.ts"
import { SessionError } from "./sessions.ts"

const failure = (reason: SessionError["reason"], message: string) =>
  Effect.fail(new SessionError({ reason, message }))

/**
 * A target has no source chat to reserve: the request is validated, and only a new guarded chat
 * may come back. A chat already reserved by a plugin is never a new one.
 */
export const checkTarget =
  (operation: GuardTargetOperation, reserved: (id: string) => boolean): GuardTargetOperation =>
  (target, options) =>
    Effect.all([parseGuardTarget(target), parseGuardOptions(options)]).pipe(
      Effect.mapError(
        () => new SessionError({ reason: "invalid", message: "Invalid guarded session request" }),
      ),
      Effect.flatMap(([parsed, settings]) => operation(parsed, settings)),
      Effect.flatMap((result) => {
        if (!Schema.is(Result)(result)) return failure("incompatible", "Invalid protection result")
        if (result.status !== "guarded")
          return failure("incompatible", "Unexpected protection level")
        if (reserved(result.chatId)) return failure("incompatible", "Unexpected protection target")
        return Effect.succeed(result)
      }),
    )
