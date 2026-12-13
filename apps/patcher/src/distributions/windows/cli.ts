import { Console, Effect } from "effect"
import { Command, Flag } from "effect/cli"

import { DoctorError } from "../../errors.ts"
import { addCommand } from "../../registry/index.ts"
import { worktreesCommand } from "../../worktrees/command.ts"
import { DOCTOR_PORT, doctor } from "./copy/doctor.ts"
import { installCommand } from "./copy/install-command.ts"
import { launch } from "./copy/launch.ts"
import {
  detect,
  pruneCommand,
  repairConfigCommand,
  statusCommand,
  stopCommand,
} from "./maintenance-commands.ts"

const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

const dev = Flag.Boolean("dev").pipe(
  Flag.withDescription("Use a development profile and load the loader and plugins from dist/"),
  Flag.withDefault(false),
)

const examples = Flag.Boolean("examples").pipe(
  Flag.withDescription("Load example plugins and the design preview for this launch"),
  Flag.withDefault(false),
)

const launchCommand = Command.make(
  "launch",
  {
    debugPort: Flag.Int("debug-port").pipe(
      Flag.withDescription("Open the Chromium remote debugging port (development only)"),
      Flag.optional,
    ),
    dev,
    examples,
    skipDoctor: Flag.Boolean("skip-doctor").pipe(
      Flag.withDescription("Do not check a new Codex build before starting it"),
      Flag.withDefault(false),
    ),
  },
  (options) =>
    launch({
      debugPort: options.debugPort,
      dev: options.dev,
      examples: options.examples,
      doctor: !options.skipDoctor,
    }).pipe(Effect.flatMap(print)),
).pipe(Command.withDescription("Start the patched copy, repatching first if the Store app changed"))

const doctorCommand = Command.make(
  "doctor",
  {
    port: Flag.Int("port").pipe(
      Flag.withDescription("Debugging port of the checked copy"),
      Flag.withDefault(DOCTOR_PORT),
    ),
    attach: Flag.Boolean("attach").pipe(
      Flag.withDescription("Check a copy already running on --port and leave it running"),
      Flag.withDefault(false),
    ),
    dev,
    examples,
    skipFidelity: Flag.Boolean("skip-fidelity").pipe(
      Flag.withDescription("Only check the adapter, do not measure the UI kit against the app"),
      Flag.withDefault(false),
    ),
    strict: Flag.Boolean("strict").pipe(
      Flag.withDescription("Require complete qualification on an isolated --attach target"),
      Flag.withDefault(false),
    ),
  },
  (options) =>
    Effect.gen(function* () {
      const report = yield* doctor({ ...options, fidelity: !options.skipFidelity })
      yield* print(report)
      if (!report.ok) {
        return yield* new DoctorError({
          message: options.strict
            ? `this build did not meet the qualification requirements: see ${report.reports}`
            : `the core is broken on this build: see ${report.reports}`,
        })
      }
    }),
).pipe(
  Command.withDescription(
    "Start the copy, check the core against this Codex build (conformance, fidelity), stop it",
  ),
)

export const cli = Command.make("codex-mod").pipe(
  Command.withDescription("Patch, run and inspect the modded copy of the Codex desktop app"),
  Command.withSubcommands([
    addCommand,
    worktreesCommand,
    detect,
    installCommand,
    statusCommand,
    launchCommand,
    doctorCommand,
    stopCommand,
    repairConfigCommand,
    pruneCommand,
  ]),
)
