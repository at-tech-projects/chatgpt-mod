import { Effect } from "effect"
import type { Scope } from "effect"

/** Runs a scoped test program; the scope (and any host it owns) closes when it ends. */
export const runScoped = <A, E>(program: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(program))
