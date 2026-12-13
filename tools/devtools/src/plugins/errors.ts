import { Schema } from "effect"

export class PluginDiscoveryError extends Schema.TaggedError<
  PluginDiscoveryError,
  { readonly brand: unique symbol }
>()("PluginDiscoveryError", { target: Schema.String, message: Schema.String }) {}
