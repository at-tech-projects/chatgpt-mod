import { Effect, Schema } from "effect"

import { Id } from "../agents/agent-scope.ts"
import {
  type GuardTargetOperation,
  parseGuardOptions,
  parseGuardTarget,
  Result,
} from "./guard-options.ts"
import { SessionError, type Sessions } from "./sessions.ts"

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

type Discussion = NonNullable<Sessions["Service"]["startGuardedDiscussion"]>

// Check both when constructing and when running an effect. A deferred discussion
// must not survive the reservation that refused it or enter one acquired later.
export const checkDiscussion =
  (send: Discussion, reserved: (id: string) => boolean): Discussion =>
  (id, text) => {
    const blocked = reserved(id)
    return Effect.suspend(() => {
      if (!Schema.is(Id)(id) || typeof text !== "string" || !text.trim())
        return failure("invalid", "Invalid discussion")
      if (blocked || reserved(id)) return failure("invalid", "Parent reserved for delegation")
      return send(id, text)
    })
  }
