import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, Layer, Option, Path, Schema } from "effect"
import { Command, Flag } from "effect/cli"
import { FetchHttpClient } from "effect/http"

import { runVisual } from "./run.ts"
import { snapshotTheme } from "./snapshot.ts"

class VisualRegression extends Schema.TaggedError<
  VisualRegression,
  { readonly brand: unique symbol }
>()("VisualRegression", { message: Schema.String }) {}

const root = Path.Path.pipe(Effect.map((path) => path.resolve(import.meta.dir, "..")))
const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))
const only = Flag.String("only").pipe(
  Flag.withDescription("Only scenarios whose name contains this text"),
  Flag.optional,
)

const run = (update: boolean) => (options: { readonly only: Option.Option<string> }) =>
  Effect.gen(function* () {
    const report = yield* runVisual(yield* root, {
      update,
      only: Option.getOrUndefined(options.only),
    })
    yield* print(report)
    if (!report.ok) {
      return yield* new VisualRegression({ message: `visual differences: see ${report.output}` })
    }
  })

const check = Command.make("check", { only }, run(false)).pipe(
  Command.withDescription("Capture the gallery and compare it to the references"),
)
const update = Command.make("update", { only }, run(true)).pipe(
  Command.withDescription("Capture the gallery and write the captures as references"),
)
const snapshot = Command.make(
  "snapshot-theme",
  { port: Flag.Int("port").pipe(Flag.withDescription("Debugging port of a running copy")) },
  (options) =>
    Effect.gen(function* () {
      const path = yield* Path.Path
      const file = path.join(yield* root, "fixtures", "codex-theme.json")
      yield* print(yield* snapshotTheme(options.port, file))
    }),
).pipe(Command.withDescription("Freeze the live Codex theme (both themes) into the fixture"))

const cli = Command.make("visual").pipe(
  Command.withDescription("Visual regression suite of the UI kit (docs/specs/fidelity.md)"),
  Command.withSubcommands([check, update, snapshot]),
)

const VisualLive = Layer.mergeAll(BunServices.layer, FetchHttpClient.layer)

// Application entry point: every layer is composed and provided here, once.
// oxlint-disable-next-line effecttsgo/strict-effect-provide
BunRuntime.runMain(Command.run(cli, { version: "0.1.0" }).pipe(Effect.provide(VisualLive)))
