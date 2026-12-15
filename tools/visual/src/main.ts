import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, Layer, Option, Path } from "effect"
import { Command, Flag } from "effect/cli"
import { FetchHttpClient } from "effect/http"

import { chooseBrowser, referenceBrowser } from "./capture/browser.ts"
import { runVisual } from "./capture/run.ts"
import { files } from "./platform.ts"
import { VisualRegression } from "./scenarios/scenarios.ts"
import { listScenes, sceneIndex } from "./serve/scenes.ts"
import { serveScenes } from "./serve/server.ts"
// oxlint-disable-next-line import/max-dependencies -- the CLI entry imports the module of each command
import { snapshotTheme } from "./snapshot.ts"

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
  Command.withDescription("Compare gallery and plugin captures to their references"),
)
const update = Command.make("update", { only }, run(true)).pipe(
  Command.withDescription("Write gallery and plugin captures as references"),
)
const snapshot = Command.make(
  "snapshot-theme",
  { port: Flag.Int("port").pipe(Flag.withDescription("Debugging port of a running copy")) },
  (options) =>
    Effect.gen(function* () {
      const path = yield* Path.Path
      const file = path.join(yield* root, "fixtures", files.theme)
      yield* print(yield* snapshotTheme(options.port, file))
    }),
).pipe(Command.withDescription("Freeze the live Codex theme (both themes) into the fixture"))

const serve = Command.make(
  "serve",
  { port: Flag.Int("port").pipe(Flag.withDefault(4174)) },
  ({ port }) => Effect.flatMap(root, (dir) => serveScenes(dir, port)),
).pipe(Command.withDescription("Serve every scene with the frozen theme on 127.0.0.1"))
const scenes = Command.make("scenes", {}, () =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const repo = path.resolve(yield* root, "../..")
    yield* Console.log(JSON.stringify(sceneIndex(yield* listScenes(repo))))
  }),
).pipe(Command.withDescription("Print the scene index as JSON, as served by /scenes.json"))
const browser = Command.make("browser", {}, () =>
  Effect.gen(function* () {
    const executable = Option.getOrNull(yield* chooseBrowser)
    yield* Console.log(JSON.stringify({ executable, reference: referenceBrowser }))
  }),
).pipe(
  Command.withDescription(
    "Print the Chromium the visual suites use (null: none found) and the reference build as JSON",
  ),
)

const cli = Command.make("visual").pipe(
  Command.withDescription("Visual regression suite of the UI kit (docs/specs/fidelity.md)"),
  Command.withSubcommands([check, update, snapshot, serve, scenes, browser]),
)

const VisualLive = Layer.mergeAll(BunServices.layer, FetchHttpClient.layer)

// Application entry point: every layer is composed and provided here, once.
// oxlint-disable-next-line effecttsgo/strict-effect-provide
BunRuntime.runMain(Command.run(cli, { version: "0.1.0" }).pipe(Effect.provide(VisualLive)))
