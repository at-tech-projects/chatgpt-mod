import { Console, Effect } from "effect"
import { Command, Flag } from "effect/cli"

import { status, stop } from "./inspect.ts"
import { prune } from "./prune.ts"
import { repairCodexConfig } from "./shared-config.ts"

const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

export const statusCommand = Command.make("status", {}, () =>
  status.pipe(Effect.flatMap(print)),
).pipe(Command.withDescription("Show the Store version, the patched copy and running copies"))

export const stopCommand = Command.make("stop", {}, () =>
  stop.pipe(Effect.flatMap((pids) => print({ stopped: pids }))),
).pipe(Command.withDescription("Stop the patched copy (never the official app)"))

export const repairConfigCommand = Command.make("repair-config", {}, () =>
  repairCodexConfig.pipe(Effect.flatMap(print)),
).pipe(
  Command.withDescription(
    "Point ~/.codex/config.toml back at the official app if a patched copy left its paths there",
  ),
)

export const pruneCommand = Command.make(
  "prune",
  {
    yes: Flag.Boolean("yes").pipe(
      Flag.withDescription("Remove the listed folders (without it, only show what would go)"),
      Flag.withDefault(false),
    ),
  },
  (options) => prune({ apply: options.yes }).pipe(Effect.flatMap(print)),
).pipe(
  Command.withDescription(
    "List, and with --yes remove, old patched copies and chatgpt-mod-<name> test homes nothing uses",
  ),
)
