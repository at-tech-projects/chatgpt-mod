import { Effect } from "effect"

import { makeDelegationPolicy } from "../../sessions/delegation-policy.ts"
import type { SessionProtection } from "../../sessions/guard-options.ts"
import { withSessionProtection } from "../../sessions/session-protection.ts"
import { SessionError, type SessionEvent, type Sessions } from "../../sessions/sessions.ts"

const missing = (name: keyof Sessions["Service"]) => () =>
  Effect.fail(new SessionError({ reason: "unavailable", message: `No test handler for ${name}` }))

const blocked = (chatId: string) =>
  Effect.succeed<SessionProtection>({
    status: "blocked",
    chatId,
    reason: "Protection non simulée.",
  })

/** Script only the operations the test expects. Unconfigured calls fail without doing any work. */
export const makeTestSessions = (overrides: Partial<Sessions["Service"]> = {}) => {
  const listeners = new Set<{ notify: (event: SessionEvent) => void }>()
  const { startTurn = missing("startTurn"), steerTurn = missing("steerTurn"), ...rest } = overrides
  const service: Sessions["Service"] = {
    create: missing("create"),
    read: missing("read"),
    list: missing("list"),
    loaded: missing("loaded"),
    children: missing("children"),
    descendants: missing("descendants"),
    resume: missing("resume"),
    fork: missing("fork"),
    archive: missing("archive"),
    unarchive: missing("unarchive"),
    compact: missing("compact"),
    revert: missing("revert"),
    listTurns: missing("listTurns"),
    protection: blocked,
    createProtected: blocked,
    ...makeDelegationPolicy().protect({ startTurn, steerTurn }),
    interruptTurn: missing("interruptTurn"),
    models: missing("models"),
    collaborationModes: missing("collaborationModes")(),
    updateThreadSettings: missing("updateThreadSettings"),
    updateTurnSettings: missing("updateTurnSettings"),
    onEvent: (listener) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const entry = { notify: listener }
          listeners.add(entry)
          return entry
        }),
        (entry) => Effect.sync(() => listeners.delete(entry)),
      ).pipe(Effect.asVoid),
    ...rest,
  }
  const emit = (event: SessionEvent) => {
    for (const entry of listeners) entry.notify(event)
  }
  // Only an explicit test handler can simulate provisioning without a parent turn.
  return {
    service: withSessionProtection(
      service,
      overrides.requestAgent,
      overrides.createGuarded ? overrides.requestAgent : undefined,
    ),
    emit,
  }
}
