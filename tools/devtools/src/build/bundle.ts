import type { BuildConfig, BuildOutput } from "bun"
import { Effect, Schema } from "effect"

export class BuildError extends Schema.TaggedError<BuildError, { readonly brand: unique symbol }>()(
  "BuildError",
  { target: Schema.String, message: Schema.String },
) {}

/** Bun.build behind an Effect boundary; failures carry the bundler logs. */
export const bundle = (target: string, config: BuildConfig) =>
  Effect.tryPromise({
    try: (): Promise<BuildOutput> => Bun.build({ ...config, throw: false }),
    catch: (cause) => new BuildError({ target, message: String(cause) }),
  }).pipe(
    Effect.flatMap((output) =>
      output.success
        ? Effect.succeed(output.outputs.map((artifact) => artifact.path))
        : Effect.fail(new BuildError({ target, message: output.logs.map(String).join("\n") })),
    ),
  )
