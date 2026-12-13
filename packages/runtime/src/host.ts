import { Cause, Deferred, Effect, Exit, Queue, Scope } from "effect"

import { type Plugin, PluginContext } from "./plugin.ts"
import { makeServiceRegistry, type ServiceRegistry } from "./services.ts"

export interface PluginStatus {
  readonly id: string
  readonly name: string
  readonly state: "pending" | "active" | "failed"
  /** Injected services that are not published yet. */
  readonly missing: ReadonlyArray<string>
  readonly error: string | null
}

interface Slot {
  readonly plugin: Plugin
  readonly config: unknown
  readonly state: PluginStatus["state"]
  readonly scope: Scope.Closeable | undefined
  readonly instance: number
  readonly error: string | null
}

/** Mutable state owned by the host's command fiber; only that fiber calls the functions below. */
interface Kernel {
  readonly hostScope: Scope.Scope
  readonly registry: ServiceRegistry
  readonly slots: Map<string, Slot>
}

const SETUP_TIMEOUT = "10 seconds"
const MAX_ROUNDS = 64

const messageOf = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause)
  return error instanceof Error ? error.message : String(error)
}

const missing = (kernel: Kernel, slot: Slot) =>
  slot.plugin.inject.filter((key) => !kernel.registry.has(key))

const toStatus = (kernel: Kernel, slot: Slot): PluginStatus => ({
  id: slot.plugin.id,
  name: slot.plugin.name,
  state: slot.state,
  missing: missing(kernel, slot),
  error: slot.error,
})

const start = (kernel: Kernel, slot: Slot) =>
  Effect.gen(function* () {
    const scope = yield* Scope.fork(kernel.hostScope)
    const instance = kernel.registry.nextInstance()
    const context = kernel.registry.pick(slot.plugin.inject)
    context.set(
      PluginContext.key,
      kernel.registry.contextFor(slot.plugin.id, slot.plugin.name, instance),
    )
    const exit = yield* slot.plugin
      .start(slot.config, context)
      .pipe(Effect.timeout(SETUP_TIMEOUT), Scope.provide(scope), Effect.exit)
    if (Exit.isSuccess(exit)) {
      kernel.slots.set(slot.plugin.id, { ...slot, state: "active", scope, instance, error: null })
      return
    }
    yield* Scope.close(scope, exit)
    const error = messageOf(exit.cause)
    kernel.slots.set(slot.plugin.id, { ...slot, state: "failed", scope: undefined, error })
    yield* Effect.logWarning(`[chatgpt-mod] plugin ${slot.plugin.id} failed: ${error}`)
  })

/** Stops a plugin after the active plugins that depend on the services it published. */
const stop = (kernel: Kernel, slot: Slot): Effect.Effect<void> =>
  Effect.gen(function* () {
    const owned = kernel.registry.ownedBy(slot.instance)
    for (const other of kernel.slots.values()) {
      if (other.state === "active" && other.plugin.inject.some((key) => owned.has(key))) {
        yield* stop(kernel, other)
      }
    }
    if (slot.scope !== undefined) yield* Scope.close(slot.scope, Exit.void)
    kernel.slots.set(slot.plugin.id, { ...slot, state: "pending", scope: undefined })
  })

const step = (kernel: Kernel) =>
  Effect.gen(function* () {
    let changed = false
    for (const slot of kernel.slots.values()) {
      const ready = missing(kernel, slot).length === 0
      if (slot.state === "active" && !ready) {
        yield* stop(kernel, slot)
        changed = true
      } else if (slot.state === "pending" && ready) {
        yield* start(kernel, slot)
        changed = true
      }
    }
    return changed
  })

/** Starts plugins whose services are available and stops those that lost one, until stable. */
const reconcile = (kernel: Kernel) =>
  Effect.gen(function* () {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      if (!(yield* step(kernel))) return
    }
  })

const load = (kernel: Kernel, plugin: Plugin, config: unknown) =>
  Effect.gen(function* () {
    const previous = kernel.slots.get(plugin.id)
    if (previous !== undefined) yield* stop(kernel, previous)
    const fresh: Slot = {
      plugin,
      config,
      state: "pending",
      scope: undefined,
      instance: 0,
      error: null,
    }
    kernel.slots.set(plugin.id, fresh)
    yield* reconcile(kernel)
    return toStatus(kernel, kernel.slots.get(plugin.id) ?? fresh)
  })

const unload = (kernel: Kernel, id: string) =>
  Effect.gen(function* () {
    const slot = kernel.slots.get(id)
    if (slot === undefined) return false
    yield* stop(kernel, slot)
    kernel.slots.delete(id)
    yield* reconcile(kernel)
    return true
  })

const statuses = (kernel: Kernel) =>
  [...kernel.slots.values()].map((slot) => toStatus(kernel, slot))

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
