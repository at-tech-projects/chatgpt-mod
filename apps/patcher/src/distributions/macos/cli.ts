import { Console, Effect, Option } from "effect"
import { Command, Flag } from "effect/cli"

import { addCommand } from "../../registry/index.ts"
import { runOfProfile } from "./automation.ts"
import {
  installMac,
  macStatus,
  prepareMac,
  requireDisabledUpdater,
  verifyInstalledMac,
} from "./copy.ts"
import { MacCopyError } from "./layout.ts"
import { requireStopped, setupDevKeychain } from "./processes.ts"
import { pruneMacReport } from "./prune.ts"
import {
  launchMac,
  prepareLaunch,
  retireAfterLaunch,
  runningMacRuns,
  stopEveryCopy,
  stopMacRun,
} from "./runs.ts"
import { detectMac } from "./source.ts"

const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

const checkFlags = (dev: boolean, automation: boolean, port?: number, seed?: string) =>
  Effect.gen(function* () {
    if (port !== undefined && (port < 1024 || port > 65535))
      return yield* new MacCopyError({ message: "Invalid debug port" })
    if ((port !== undefined || automation) && !dev)
      return yield* new MacCopyError({ message: "Use --dev with --automation or --debug-port" })
    if (seed !== undefined && !automation)
      return yield* new MacCopyError({ message: "--seed requires --automation" })
  })

const launch = Command.make(
  "launch",
  {
    dev: Flag.Boolean("dev").pipe(
      Flag.withDescription("Use the development home, keychain and dist/"),
      Flag.withDefault(false),
    ),
    examples: Flag.Boolean("examples").pipe(
      Flag.withDescription("Load example plugins and the design preview for this launch"),
      Flag.withDefault(false),
    ),
    automation: Flag.Boolean("automation").pipe(
      Flag.withDescription("Fresh development home and non-interactive keychain for one test run"),
      Flag.withDefault(false),
    ),
    debugPort: Flag.Int("debug-port").pipe(
      Flag.withDescription("Loopback CDP port for development only"),
      Flag.optional,
    ),
    seed: Flag.Directory("seed", { mustExist: true }).pipe(
      Flag.withDescription(
        "Copy the regular files of this folder into the fresh Codex home (with --automation)",
      ),
      Flag.optional,
    ),
  },
  ({ dev, examples, automation, debugPort, seed }) =>
    Effect.gen(function* () {
      const port = Option.getOrUndefined(debugPort)
      const seedDir = Option.getOrUndefined(seed)
      yield* checkFlags(dev, automation, port, seedDir)
      // The local ad-hoc bundle still asks for "Codex Storage Key". Never present
      // the session keychain to it, including after an unknown upstream update.
      if (!dev)
        return yield* new MacCopyError({
          message:
            "This experimental macOS copy still uses the Codex Storage Key identity. Use launch --dev --automation or launch --dev with a private keychain.",
        })
      const { shared } = yield* prepareLaunch(automation)
      const plan = yield* prepareMac
      yield* requireDisabledUpdater(plan)
      yield* verifyInstalledMac(plan)
      // Retirement and the result stay supervised, so an interrupted disposable launch that
      // printed no result stops its run.
      yield* launchMac(
        {
          bundle: plan.bundle,
          official: plan.source.location,
          examples,
          dev,
          port,
          automation,
          ...(seedDir !== undefined && { seed: seedDir }),
        },
        (started) =>
          Effect.gen(function* () {
            const retired =
              started.injected > 0
                ? yield* retireAfterLaunch(plan.bundle, started.pid, shared).pipe(
                    Effect.catch((error) => Effect.logWarning(error.message).pipe(Effect.as([]))),
                  )
                : []
            yield* print({
              ...started,
              ...(automation && { run: runOfProfile(started.profileDir) }),
              retired,
            })
          }),
      )
    }),
)

export const macCli = Command.make("codex-mod").pipe(
  Command.withDescription("Experimental macOS copy. Use launch --dev for an isolated profile"),
  Command.withSubcommands([
    Command.make("detect", {}, () => detectMac.pipe(Effect.flatMap(print))),
    Command.make("status", {}, () =>
      Effect.gen(function* () {
        const running = (yield* runningMacRuns).map(({ args: _args, ...copy }) => copy)
        yield* print({ ...(yield* macStatus), running })
      }),
    ),
    Command.make("install", {}, () => installMac.pipe(Effect.flatMap(print))),
    Command.make("dev-keychain", {}, () =>
      Effect.gen(function* () {
        yield* requireStopped
        yield* print({ keychain: yield* setupDevKeychain })
      }),
    ).pipe(Command.withDescription("Create or verify the development keychain via macOS")),
    addCommand,
    launch,
    Command.make(
      "stop",
      {
        run: Flag.String("run").pipe(
          Flag.withDescription("Stop only this disposable run and remove its profile"),
          Flag.optional,
        ),
      },
      ({ run }) =>
        Effect.gen(function* () {
          if (Option.isSome(run)) return yield* print(yield* stopMacRun(run.value))
          yield* print(yield* stopEveryCopy)
        }),
    ),
    Command.make("prune", { yes: Flag.Boolean("yes").pipe(Flag.withDefault(false)) }, ({ yes }) =>
      Effect.gen(function* () {
        yield* requireStopped
        const plan = yield* prepareMac
        yield* verifyInstalledMac(plan)
        yield* print(yield* pruneMacReport(plan.bundle, yes))
      }),
    ).pipe(
      Command.withDescription(
        "List retired bundles, disposable profiles and old launch logs. --yes removes the disposable profiles and old logs. Retired bundles stay until launch confirms a verified start.",
      ),
    ),
  ]),
)
