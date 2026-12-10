import { Cause, Context, Effect, Schema } from "effect"
import type { Scope } from "effect"

type AnyKey = Context.Key<unknown, unknown>
type IdentifierOf<K> = K extends Context.Key<infer I, unknown> ? I : never

export class ServiceConflictError extends Schema.TaggedError<
  ServiceConflictError,
  { readonly brand: unique symbol }
>()("ServiceConflictError", { service: Schema.String, owner: Schema.String }) {}

class PluginConfigError extends Schema.TaggedError<
  PluginConfigError,
  { readonly brand: unique symbol }
>()("PluginConfigError", { plugin: Schema.String, message: Schema.String }) {}

class PluginSetupError extends Schema.TaggedError<
  PluginSetupError,
  { readonly brand: unique symbol }
>()("PluginSetupError", { plugin: Schema.String, message: Schema.String }) {}

/** Per-instance capabilities handed to a plugin by the host. */
export class PluginContext extends Context.Service<
  PluginContext,
  {
    readonly id: string
    /** Display name (definePlugin's `name`, or the id). */
    readonly name: string
    /** Publishes a service until the calling scope closes (usually the plugin's own scope). */
    readonly publish: (
      key: string,
      service: unknown,
    ) => Effect.Effect<void, ServiceConflictError, Scope.Scope>
  }
>()("@chatgpt-mod/runtime/PluginContext") {}

/** Publishes `service` under `key` for other plugins; it is withdrawn when the plugin stops. */
export const provide = <I, S>(key: Context.Key<I, S>, service: S) =>
  Effect.gen(function* () {
    const context = yield* PluginContext
    yield* context.publish(key.key, service)
  })

export interface PluginDefinition<Config, E, Inject extends ReadonlyArray<AnyKey>> {
  /** Stable lowercase id, also used as the configuration key. */
  readonly id: string
  readonly name?: string
  /** Services that must be published before the plugin starts; losing one stops the plugin. */
  readonly inject?: Inject
  /** Decodes the raw user configuration (config.json) for this plugin. */
  readonly config: Schema.ConstraintDecoder<Config>
  /**
   * Installs the plugin. Every resource acquired in the provided scope is released when the
   * plugin is unloaded, reloaded or loses an injected service. Fork long-running work with
   * Effect.forkScoped; setup itself should return once the plugin is installed.
   */
  readonly setup: (
    config: Config,
  ) => Effect.Effect<void, E, Scope.Scope | PluginContext | IdentifierOf<Inject[number]>>
}

/** Type-erased plugin as seen by the host. */
export interface Plugin {
  readonly id: string
  readonly name: string
  readonly inject: ReadonlyArray<string>
  readonly start: (
    config: unknown,
    services: ReadonlyMap<string, unknown>,
  ) => Effect.Effect<void, PluginConfigError | PluginSetupError, Scope.Scope>
}

const describe = (error: unknown) => {
  if (error instanceof Error && error.message !== "") return error.message
  return error instanceof Error ? `${error.name} ${JSON.stringify(error)}` : String(error)
}

export const definePlugin = <Config, E, const Inject extends ReadonlyArray<AnyKey> = readonly []>(
  definition: PluginDefinition<Config, E, Inject>,
): Plugin => ({
  id: definition.id,
  name: definition.name ?? definition.id,
  inject: (definition.inject ?? []).map((key) => key.key),
  start: (config, services) =>
    Schema.decodeUnknownEffect(definition.config)(config).pipe(
      Effect.mapError(
        (error) => new PluginConfigError({ plugin: definition.id, message: error.message }),
      ),
      Effect.flatMap((decoded) =>
        definition.setup(decoded).pipe(
          Effect.catchCause((cause) =>
            Effect.fail(
              new PluginSetupError({
                plugin: definition.id,
                message: describe(Cause.squash(cause)),
              }),
            ),
          ),
        ),
      ),
      Effect.provideContext(
        Context.makeUnsafe<PluginContext | IdentifierOf<Inject[number]>>(services),
      ),
    ),
})
