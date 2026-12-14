import { Effect, Schema } from "effect"

import { AGENT_PROVISION_PROMPT } from "./provision-prompt.ts"
import { SessionError, type Sessions } from "./sessions.ts"

type Turns = Pick<Sessions["Service"], "startTurn" | "steerTurn">
type Delegation = Pick<Sessions["Service"], "requireDelegation" | "requestAgent">
const validId = Schema.is(Schema.String.check(Schema.isPattern(/\S/u)))
const invalid = (message: string) => Effect.fail(new SessionError({ reason: "invalid", message }))

/** One policy per host, shared by all plugins in that host. */
export const makeDelegationPolicy = () => {
  const counts = new Map<string, number>()
  const required = (id: string) => counts.has(id)
  const requireDelegation: Delegation["requireDelegation"] = (id) =>
    validId(id)
      ? Effect.acquireRelease(
          Effect.sync(() => counts.set(id, (counts.get(id) ?? 0) + 1)),
          () =>
            Effect.sync(() => {
              const remaining = (counts.get(id) ?? 0) - 1
              if (remaining > 0) counts.set(id, remaining)
              else counts.delete(id)
            }),
        ).pipe(Effect.asVoid)
      : invalid("Missing chat id")

  const work = <A>(id: string, send: () => Effect.Effect<A, SessionError>) =>
    Effect.suspend(() => (required(id) ? invalid("This chat requires delegation") : send()))

  const protect = ({ startTurn, steerTurn }: Turns): Turns & Delegation => ({
    requireDelegation,
    startTurn: (id, text, options) => work(id, () => startTurn(id, text, options)),
    steerTurn: (id, turnId, text) => work(id, () => steerTurn(id, turnId, text)),
    // Only this closure has the original startTurn. Matching prompt text grants no exception.
    requestAgent: (id) =>
      Effect.suspend(() =>
        validId(id) ? startTurn(id, AGENT_PROVISION_PROMPT) : invalid("Missing chat id"),
      ),
  })
  return { required, protect }
}
