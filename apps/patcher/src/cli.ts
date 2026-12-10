import { Console, Effect } from "effect"
import { Command, Flag } from "effect/cli"

import { status, stop } from "./inspect.ts"
import { install } from "./install.ts"
import { launch } from "./launch.ts"
import { StoreApp } from "./store.ts"

const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

const detect = Command.make("detect", {}, () =>
  Effect.gen(function* () {
    yield* print(yield* (yield* StoreApp).detect)
  }),
).pipe(Command.withDescription("Find the Microsoft Store install of Codex and its version"))

const installCommand = Command.make(
  "install",
  {
    force: Flag.Boolean("force").pipe(
      Flag.withDescription("Copy the app folder again"),
      Flag.withDefault(false),
    ),
  },
  ({ force }) => install({ force }).pipe(Effect.flatMap(print)),
).pipe(Command.withDescription("Create or refresh the patched copy for the current Store version"))

const statusCommand = Command.make("status", {}, () => status.pipe(Effect.flatMap(print))).pipe(
  Command.withDescription("Show the Store version, the patched copy and running copies"),
)

const launchCommand = Command.make(
  "launch",
  {
    debugPort: Flag.Int("debug-port").pipe(
      Flag.withDescription("Open the Chromium remote debugging port (development only)"),
      Flag.optional,
    ),
    dev: Flag.Boolean("dev").pipe(
      Flag.withDescription("Load the loader and plugins from this repository's dist/"),
      Flag.withDefault(false),
    ),
  },
  (options) => launch(options).pipe(Effect.flatMap(print)),
).pipe(Command.withDescription("Start the patched copy, repatching first if the Store app changed"))

const stopCommand = Command.make("stop", {}, () =>
  stop.pipe(Effect.flatMap((pids) => print({ stopped: pids }))),
).pipe(Command.withDescription("Stop the patched copy (never the official app)"))

export const cli = Command.make("chatgpt-mod").pipe(
  Command.withDescription("Patch, run and inspect the modded copy of the Codex desktop app"),
  Command.withSubcommands([detect, installCommand, statusCommand, launchCommand, stopCommand]),
)
