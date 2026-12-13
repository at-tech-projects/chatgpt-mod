import { Console, Effect, Option } from "effect"
import { Command, Flag } from "effect/cli"

import { installMac, macStatus, prepareMac, verifyInstalledMac } from "./mac-copy.ts"
import { MacCopyError } from "./mac-layout.ts"
import { requireStopped, runningMac, setupDevKeychain, startMac, stopMac } from "./mac-processes.ts"
import { pruneMacAutomation, pruneMacBundles } from "./mac-prune.ts"
import { detectMac } from "./macos.ts"
import { addCommand } from "./registry/index.ts"

const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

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
  },
  ({ dev, examples, automation, debugPort }) =>
    Effect.gen(function* () {
      const port = Option.getOrUndefined(debugPort)
      if (port !== undefined && (port < 1024 || port > 65535))
        return yield* new MacCopyError({ message: "Invalid debug port" })
      if ((port !== undefined || automation) && !dev)
        return yield* new MacCopyError({ message: "Use --dev with --automation or --debug-port" })
      // The local ad-hoc bundle still asks for "Codex Storage Key". Never present
      // the session keychain to it, including after an unknown upstream update.
      if (!dev)
        return yield* new MacCopyError({
          message:
            "This experimental macOS copy still uses the Codex Storage Key identity. Use launch --dev --automation or launch --dev with a private keychain.",
        })
      yield* requireStopped
      const plan = yield* prepareMac
      yield* verifyInstalledMac(plan)
      if (automation) yield* pruneMacAutomation(true)
      const started = yield* startMac({
        bundle: plan.bundle,
        official: plan.source.location,
        examples,
        dev,
        port,
        automation,
      })
      const retired =
        started.injected > 0
          ? yield* pruneMacBundles(plan.bundle, true).pipe(
              Effect.catch((error) => Effect.logWarning(error.message).pipe(Effect.as([]))),
            )
          : []
      yield* print({ ...started, retired })
    }),
)

export const macCli = Command.make("codex-mod").pipe(
  Command.withDescription("Experimental macOS copy. Use launch --dev for an isolated profile"),
  Command.withSubcommands([
    Command.make("detect", {}, () => detectMac.pipe(Effect.flatMap(print))),
    Command.make("status", {}, () =>
      Effect.gen(function* () {
        yield* print({ ...(yield* macStatus), running: yield* runningMac })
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
    Command.make("stop", {}, () =>
      Effect.gen(function* () {
        const result = yield* stopMac
        yield* print({ ...result, automation: yield* pruneMacAutomation(true) })
      }),
    ),
    Command.make("prune", { yes: Flag.Boolean("yes").pipe(Flag.withDefault(false)) }, ({ yes }) =>
      Effect.gen(function* () {
        yield* requireStopped
        const plan = yield* prepareMac
        yield* verifyInstalledMac(plan)
        const candidates = [
          ...(yield* pruneMacBundles(plan.bundle, yes)),
          ...(yield* pruneMacAutomation(yes)),
        ]
        yield* print({
          applied: yes,
          keep: plan.bundle,
          candidates,
          bytes: candidates.reduce((sum, c) => sum + c.bytes, 0),
        })
      }),
    ).pipe(
      Command.withDescription(
        "Preview retired bundles and disposable profiles. Pass --yes to remove them.",
      ),
    ),
  ]),
)
