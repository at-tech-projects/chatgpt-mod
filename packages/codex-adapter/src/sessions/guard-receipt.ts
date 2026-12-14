import {
  defineStore,
  GuardedSessionOptions,
  SessionError,
  type SessionThread,
  type StorageClient,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { DispatchReceipt, name } from "./coordination-models.ts"
import { guardableRoot } from "./protection.ts"

// Private receipt of the last guarded root of this window, kept by the adapter.
export const Parent = Schema.Struct({
  id: Schema.NonEmptyString.check(Schema.isTrimmed()),
  cwd: Schema.NonEmptyString,
  options: Schema.optionalKey(GuardedSessionOptions),
  dispatch: Schema.optionalKey(DispatchReceipt),
  /** Coordination model that worked after a fallback. Used first for this parent. */
  coordination: Schema.optionalKey(name),
  /** The request travels without tool output for this parent, after a provider rejected it. */
  channel: Schema.optionalKey(Schema.Literal("instructions")),
})
export const record = defineStore("guarded-parent", 1, Parent)

export const matches = (thread: SessionThread, saved: typeof Parent.Type) =>
  guardableRoot(thread) && thread.id === saved.id && thread.cwd === saved.cwd

// Only the receipt of this exact parent changes. A missing or other receipt is left untouched.
export const update = (
  storage: StorageClient,
  parent: SessionThread,
  change: Partial<Pick<typeof Parent.Type, "dispatch" | "coordination" | "channel">>,
  warning: string,
) =>
  Effect.gen(function* () {
    const { value, revision } = yield* storage.read(record)
    if (value && matches(parent, value))
      yield* storage.compareAndSet(record, revision, { ...value, ...change })
  }).pipe(Effect.catch(() => Effect.logWarning(warning)))

/** Only the receipt of this exact root may supply its options or its coordination model. */
export const receiptOf = (storage: StorageClient) => (id: string) =>
  storage.read(record).pipe(
    Effect.map(({ value }) => (value?.id === id ? value : undefined)),
    Effect.mapError(
      () => new SessionError({ reason: "unavailable", message: "Reçu de session illisible." }),
    ),
  )
