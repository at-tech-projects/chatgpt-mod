import { Effect } from "effect"

import { type PluginContext, ServiceConflictError } from "./plugin.ts"

interface Published {
  readonly owner: string
  readonly instance: number
  readonly service: unknown
}

/** Services published by running plugin instances, keyed by Context key. */
export interface ServiceRegistry {
  readonly has: (key: string) => boolean
  readonly pick: (keys: ReadonlyArray<string>) => Map<string, unknown>
  readonly ownedBy: (instance: number) => ReadonlySet<string>
  readonly nextInstance: () => number
  readonly contextFor: (owner: string, name: string, instance: number) => PluginContext["Service"]
}

export const makeServiceRegistry = (wake: Effect.Effect<void>): ServiceRegistry => {
  const services = new Map<string, Published>()
  let instances = 0

  const withdraw = (key: string, instance: number) =>
    Effect.sync(() => {
      if (services.get(key)?.instance === instance) services.delete(key)
    }).pipe(Effect.andThen(wake))

  return {
    has: (key) => services.has(key),
    pick: (keys) => new Map(keys.map((key) => [key, services.get(key)?.service])),
    ownedBy: (instance) =>
      new Set([...services].filter(([, entry]) => entry.instance === instance).map(([key]) => key)),
    nextInstance: () => {
      instances += 1
      return instances
    },
    contextFor: (owner, name, instance) => ({
      id: owner,
      name,
      publish: (key, service) =>
        Effect.gen(function* () {
          const current = services.get(key)
          if (current !== undefined) {
            return yield* new ServiceConflictError({ service: key, owner: current.owner })
          }
          services.set(key, { owner, instance, service })
          yield* Effect.addFinalizer(() => withdraw(key, instance))
          yield* wake
        }),
    }),
  }
}
