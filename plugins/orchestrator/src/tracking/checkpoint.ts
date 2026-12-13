import { defineStore, openStorage, Sessions, watchAutoCompaction } from "@chatgpt-mod/sdk"
import { Effect, Equal, Schema } from "effect"

import { canDelegate } from "./board.ts"
import type { createBoard } from "./tracking.ts"

type Monitor = Effect.Success<ReturnType<typeof createBoard>>
const checkpointMission = Schema.Struct({
  id: Schema.String,
  attempt: Schema.Natural,
  state: Schema.String,
  jobId: Schema.optionalKey(Schema.String),
})

const checkpoint = defineStore(
  "context-checkpoint",
  1,
  Schema.Struct({
    turnId: Schema.String,
    summary: Schema.String,
    tickets: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        phase: Schema.String,
        state: Schema.String,
        agent: Schema.NullOr(Schema.String),
        revision: Schema.optionalKey(Schema.Natural),
        jobId: Schema.optionalKey(Schema.String),
        missions: Schema.optionalKey(Schema.Array(checkpointMission)),
      }),
    ),
  }),
)

export const watch = (monitor: Monitor, chatId: string) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const { projectId } = monitor.location
    const storage = yield* openStorage({ projectId, chatId })
    let view = monitor.board.view.get()
    const ready = () => !view.busy && view.error === "" && monitor.board.view.get() === view
    yield* watchAutoCompaction({
      chatId,
      threshold: 0.75,
      rearmBelow: 0.55,
      guard: (thread, stage) =>
        Effect.gen(function* () {
          if (stage === "save") view = monitor.board.view.get()
          const control = view.protectedSession
          if (
            thread.parentThreadId !== null ||
            (thread.projectId ?? thread.cwd) !== projectId ||
            control?.chatId !== chatId ||
            !canDelegate(control) ||
            !ready()
          )
            return false
          const proof = yield* sessions.protection(chatId)
          return proof.chatId === chatId && proof.status === control.status && ready()
        }),
      save: (turnId) =>
        Effect.gen(function* () {
          // Project only checkpoint fields, including nested missions, before the strict storage codec.
          const snapshot = yield* Schema.decodeEffect(checkpoint.schema)({
            turnId,
            summary: view.summary,
            tickets: view.progress,
          })
          const revision = yield* storage.transaction(checkpoint, () => snapshot)
          const stored = yield* storage.read(checkpoint)
          if (
            stored.revision !== revision ||
            !stored.value ||
            !Equal.equals(stored.value, snapshot)
          )
            return yield* Effect.fail("unconfirmed checkpoint")
        }),
      resume: () => Effect.sync(monitor.sync),
    })
  })
