import { Deferred, Effect, Queue } from "effect"
import type { Scope } from "effect"

import { type Kernel, load, type PluginStatus, reconcile, statuses, unload } from "./kernel.ts"
import type { Plugin } from "./plugin.ts"
import { makeServiceRegistry } from "./services.ts"

/** Owns plugin instances and the services they publish; see docs/specs/plugin-api.md. */
export interface PluginHost {
  /** Loads a plugin, replacing (and disposing) any loaded plugin with the same id. */
  readonly load: (plugin: Plugin, config?: unknown) => Effect.Effect<PluginStatus>
  /** Disposes a plugin and forgets it. Returns false when the id is unknown. */
  readonly unload: (id: string) => Effect.Effect<boolean>
  readonly status: Effect.Effect<ReadonlyArray<PluginStatus>>
}

type Command =
  | {
      readonly _tag: "Load"
      readonly plugin: Plugin
      readonly config: unknown
      readonly done: Deferred.Deferred<PluginStatus>
    }
  | { readonly _tag: "Unload"; readonly id: string; readonly done: Deferred.Deferred<boolean> }
  | { readonly _tag: "Reconcile" }

const handle = (kernel: Kernel, command: Command): Effect.Effect<unknown> => {
  switch (command._tag) {
    case "Load": {
      return load(kernel, command.plugin, command.config).pipe(
        Effect.flatMap((status) => Deferred.succeed(command.done, status)),
      )
    }
    case "Unload": {
      return unload(kernel, command.id).pipe(
        Effect.flatMap((found) => Deferred.succeed(command.done, found)),
      )
    }
    case "Reconcile": {
      return reconcile(kernel)
    }
  }
}

/**
 * Creates a plugin host bound to the current scope. Commands are processed one at a time by a
 * single fiber, so plugin lifecycles never interleave. Closing the scope disposes every plugin.
 */
export const makeHost: Effect.Effect<PluginHost, never, Scope.Scope> = Effect.gen(function* () {
  const commands = yield* Queue.unbounded<Command>()
  const kernel: Kernel = {
    hostScope: yield* Effect.scope,
    registry: makeServiceRegistry(Queue.offer(commands, { _tag: "Reconcile" }).pipe(Effect.asVoid)),
    slots: new Map(),
  }
  yield* Queue.take(commands).pipe(
    Effect.flatMap((command) => handle(kernel, command)),
    Effect.forever,
    Effect.forkScoped,
  )

  const request = <A>(make: (done: Deferred.Deferred<A>) => Command) =>
    Effect.gen(function* () {
      const done = yield* Deferred.make<A>()
      yield* Queue.offer(commands, make(done))
      return yield* Deferred.await(done)
    })

  return {
    load: (plugin, config) => request((done) => ({ _tag: "Load", plugin, config, done })),
    unload: (id) => request((done) => ({ _tag: "Unload", id, done })),
    status: Effect.sync(() => statuses(kernel)),
  }
})
