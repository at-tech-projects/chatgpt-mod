import type { AppServer, SessionEvent, Sessions } from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import {
  FullTurn,
  Id,
  Item,
  Mode,
  Status,
  Thread,
  toItem,
  toMode,
  toThread,
  toTurn,
} from "./sessions-protocol.ts"

const Started = Schema.Struct({ thread: Thread })
const Changed = Schema.Struct({ threadId: Id, status: Status })
const Settings = Schema.Struct({
  threadId: Id,
  threadSettings: Schema.Struct({
    model: Id,
    effort: Schema.NullOr(Id),
    serviceTier: Schema.NullOr(Id),
    collaborationMode: Mode,
  }),
})
const ThreadRef = Schema.Struct({ threadId: Id })
const TurnRef = Schema.Struct({ threadId: Id, turnId: Id })
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Breakdown = Schema.Struct({
  totalTokens: Count,
  inputTokens: Count,
  cachedInputTokens: Count,
  cacheWriteInputTokens: Count.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  outputTokens: Count,
  reasoningOutputTokens: Count,
})
const Usage = Schema.Struct({
  ...TurnRef.fields,
  tokenUsage: Schema.Struct({
    total: Breakdown,
    last: Breakdown,
    modelContextWindow: Schema.NullOr(Count).pipe(
      Schema.withDecodingDefaultKey(Effect.succeed(null)),
    ),
  }),
})
const TurnEvent = Schema.Struct({ threadId: Id, turn: FullTurn })
const turns = {
  started: TurnEvent.check(Schema.makeFilter(({ turn }) => turn.status === "inProgress")),
  completed: TurnEvent.check(Schema.makeFilter(({ turn }) => turn.status !== "inProgress")),
}
const TurnError = Schema.Struct({
  ...TurnRef.fields,
  error: Schema.Struct({ message: Schema.String }),
  willRetry: Schema.Boolean,
})
const ItemEvent = Schema.Struct({ ...TurnRef.fields, item: Item })

const lifecycle = ["archived", "unarchived", "closed", "deleted", "reverted"] as const

// Both notification formats can describe the same turn, in either order.
const deduplicateCompactions = (listener: (event: SessionEvent) => void) => {
  const seen = new Set<string>()
  return (event: SessionEvent) => {
    if (event.kind === "compacted") {
      const key = JSON.stringify([event.threadId, event.turnId])
      if (seen.has(key)) return
      seen.add(key)
    }
    listener(event)
  }
}

const watchFor =
  (server: AppServer["Service"], listener: (event: SessionEvent) => void) =>
  <A>(method: string, schema: Schema.Decoder<A>, map: (data: A) => SessionEvent) => {
    const decode = Schema.decodeUnknownOption(schema)
    return server.notifications(method, (raw) => {
      const parsed = decode(raw)
      if (Option.isSome(parsed)) listener(map(parsed.value))
    })
  }

export const sessionEvents =
  (server: AppServer["Service"]): Sessions["Service"]["onEvent"] =>
  (listener) =>
    Effect.gen(function* () {
      const watch = watchFor(server, deduplicateCompactions(listener))
      yield* watch("thread/started", Started, ({ thread }) => ({
        kind: "started",
        threadId: thread.id,
        thread: toThread(thread),
      }))
      yield* watch("thread/status/changed", Changed, (change) => ({ kind: "status", ...change }))
      yield* watch("thread/settings/updated", Settings, ({ threadId, threadSettings }) => ({
        kind: "settings",
        threadId,
        ...threadSettings,
        collaborationMode: toMode(threadSettings.collaborationMode),
      }))
      for (const kind of lifecycle) {
        yield* watch(`thread/${kind}`, ThreadRef, ({ threadId }) => ({ kind, threadId }))
      }
      yield* watch("thread/compacted", TurnRef, (ref) => ({ kind: "compacted", ...ref }))
      yield* watch("thread/tokenUsage/updated", Usage, ({ tokenUsage, ...ref }) => ({
        kind: "token-usage",
        ...ref,
        ...tokenUsage,
      }))
      yield* watch("error", TurnError, ({ error, ...ref }) => ({
        kind: "turn-error",
        ...ref,
        message: error.message,
      }))
      for (const phase of ["started", "completed"] as const) {
        yield* watch(`turn/${phase}`, turns[phase], ({ threadId, turn }) => ({
          kind: `turn-${phase}`,
          threadId,
          turn: toTurn(turn),
        }))
        yield* watch(`item/${phase}`, ItemEvent, ({ threadId, turnId, item }) =>
          phase === "completed" && item.type === "contextCompaction"
            ? { kind: "compacted", threadId, turnId }
            : { kind: `item-${phase}`, threadId, turnId, item: toItem(item) },
        )
      }
    })
