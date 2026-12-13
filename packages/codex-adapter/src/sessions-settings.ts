import { SessionError, type Sessions, type SessionThread } from "@chatgpt-mod/sdk"
import { Effect, Schedule, Schema } from "effect"

import { Empty, encodeMode, Id, ThreadPatch, TurnPatch } from "./sessions-protocol.ts"
import type { Request } from "./sessions.ts"

const Updated = Schema.Struct({ status: Schema.Literals(["applied", "targetUnavailable"]) })
const clean = Id.check(Schema.isTrimmed(), Schema.isPattern(/^[^\p{Cc}]+$/u))
const Binding = Schema.Struct({
  threadId: clean.check(Schema.isMaxLength(512)),
  cwd: clean.check(
    Schema.isMaxLength(32_767),
    Schema.isPattern(/^(?:[a-zA-Z]:[\\/]|\/)[^\\/]/u),
    Schema.makeFilter((cwd) =>
      cwd
        .split(/[\\/]/u)
        .slice(1)
        .every((part) => part !== "" && part !== "." && part !== ".."),
    ),
  ),
})

const ready = (thread: SessionThread) =>
  thread.parentThreadId !== null &&
  thread.parentThreadId !== thread.id &&
  thread.forkedFromId === null &&
  (thread.attachedToThreadId === undefined || thread.attachedToThreadId === null) &&
  thread.status.type === "idle" &&
  thread.canAcceptDirectInput === true

type Read = Sessions["Service"]["read"]

// The CLI can acknowledge the update before thread/read sees it. Only retry the old cwd.
const confirm = (read: Read, before: SessionThread, cwd: string) =>
  read(before.id).pipe(
    Effect.flatMap((after) => {
      if (
        !ready(after) ||
        after.sessionId !== before.sessionId ||
        after.parentThreadId !== before.parentThreadId ||
        (after.cwd !== before.cwd && after.cwd !== cwd)
      )
        return Effect.fail(
          new SessionError({ reason: "incompatible", message: "Agent changed during binding" }),
        )
      return Effect.succeed(after.cwd === cwd)
    }),
    Effect.repeat({ schedule: Schedule.spaced("50 millis"), until: (bound) => bound }),
    Effect.timeoutOrElse({
      duration: "2 seconds",
      orElse: () =>
        Effect.fail(
          new SessionError({ reason: "unavailable", message: "Worktree binding unconfirmed" }),
        ),
    }),
    Effect.asVoid,
  )

export const settings = (
  request: Request,
  read: Read,
): Pick<Sessions["Service"], "bindWorktree" | "updateThreadSettings" | "updateTurnSettings"> => ({
  bindWorktree: (threadId, cwd) =>
    Effect.gen(function* () {
      const params = { threadId, cwd }
      if (!Schema.is(Binding)(params))
        return yield* new SessionError({ reason: "invalid", message: "Invalid worktree target" })
      const before = yield* read(threadId)
      if (!ready(before))
        return yield* new SessionError({ reason: "invalid", message: "Expected an idle child" })
      if (before.cwd === cwd) return
      yield* request("thread/settings/update", Binding, params, Empty)
      yield* confirm(read, before, cwd)
    }),
  updateThreadSettings: (threadId, patch) =>
    request(
      "thread/settings/update",
      ThreadPatch,
      { ...patch, threadId },
      Empty,
      ({ collaborationMode, ...rest }) => ({ ...rest, ...encodeMode(collaborationMode) }),
    ).pipe(Effect.asVoid),
  updateTurnSettings: (threadId, turnId, patch) =>
    request("turn/settings/update", TurnPatch, { ...patch, threadId, turnId }, Updated).pipe(
      Effect.map(({ status }) => status),
    ),
})
