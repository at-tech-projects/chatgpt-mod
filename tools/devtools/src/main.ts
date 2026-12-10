import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Layer, Path } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { FetchHttpClient } from "effect/http"

import { buildAll } from "./build/build.ts"
import { evaluate, reloadPages, screenshot } from "./cdp/commands.ts"
import { dev } from "./dev.ts"

const root = Path.Path.pipe(Effect.map((path) => path.resolve(import.meta.dir, "..", "..", "..")))
const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))
const port = Flag.Int("port").pipe(
  Flag.withDescription("Remote debugging port"),
  Flag.withDefault(9333),
)

const build = Command.make("build", {}, () =>
  root.pipe(Effect.flatMap(buildAll), Effect.flatMap(print)),
)

const devCommand = Command.make(
  "dev",
  {
    port: Flag.Int("port").pipe(
      Flag.withDescription("Reload the app on this debugging port"),
      Flag.optional,
    ),
  },
  (options) =>
    root.pipe(
      Effect.flatMap((dir) =>
        dev(dir, options.port._tag === "Some" ? options.port.value : undefined),
      ),
    ),
)

const evalCommand = Command.make(
  "eval",
  {
    port,
    code: Argument.String("code"),
    file: Flag.Boolean("file").pipe(
      Flag.withDescription("Treat <code> as a path to a script file"),
      Flag.withDefault(false),
    ),
  },
  (options) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const expression = options.file ? yield* fs.readFileString(options.code) : options.code
      yield* print(yield* evaluate(options.port, expression))
    }),
)

const status = Command.make("status", { port }, (options) =>
  evaluate(
    options.port,
    "({ plugins: globalThis.__chatgptMod?.status(), anchors: globalThis.__chatgptMod?.diagnostics() })",
  ).pipe(Effect.flatMap(print)),
)

const shot = Command.make("shot", { port, file: Argument.String("file") }, (options) =>
  screenshot(options.port, options.file).pipe(Effect.flatMap(print)),
)

const reload = Command.make("reload", { port }, (options) =>
  reloadPages(options.port).pipe(Effect.flatMap(print)),
)

const cli = Command.make("devtools").pipe(
  Command.withDescription("Build chatgpt-mod and drive a running patched copy over CDP"),
  Command.withSubcommands([build, devCommand, evalCommand, status, shot, reload]),
)

const DevtoolsLive = Layer.mergeAll(BunServices.layer, FetchHttpClient.layer)

// Application entry point: every layer is composed and provided here, once.
// oxlint-disable-next-line effecttsgo/strict-effect-provide
BunRuntime.runMain(Command.run(cli, { version: "0.1.0" }).pipe(Effect.provide(DevtoolsLive)))
