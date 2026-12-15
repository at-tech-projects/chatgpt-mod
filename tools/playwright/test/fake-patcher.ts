import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Layer } from "effect"

import { DesktopError } from "../src/errors.ts"
import { type LaunchOutput, Patcher } from "../src/patcher.ts"

export const RUN = "chatgpt-mod-automation-test"

/** Runs `body` with a temporary folder removed afterwards. */
export const withTemp = <A>(body: (dir: string) => Promise<A>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const dir = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-harness-" }),
        )
        return yield* Effect.promise(() => body(dir))
      }),
    ).pipe(Effect.provide(BunServices.layer)),
  )

interface FakeOptions {
  /** Folder of the logs the fake launch writes. */
  readonly dir: string
  readonly launchDelay?: number
  /**
   * Writes the DevTools line of the copy in the launch log. Without it, the harness polls the log
   * for 5 s before it gives up attaching. Default: true.
   */
  readonly announce?: boolean
  /** Called once the launch has begun, with the seed folder the harness gave to it. */
  readonly onLaunch?: (seed: string) => Promise<void> | void
  /** Called when the harness stops the run. */
  readonly onStop?: () => Promise<void> | void
  /** Output of a stop --run that fails, like a copy that survives TERM. */
  readonly stopFailure?: string
}

/** A patcher that records its calls and launches nothing. Nothing listens on its port. */
export const fakePatcher = (events: Array<string>, options: FakeOptions) =>
  Layer.succeed(Patcher, {
    launch: (launch) =>
      Effect.gen(function* () {
        events.push("launch")
        yield* Effect.promise(async () => {
          await options.onLaunch?.(launch.seed)
        })
        yield* Effect.sleep(options.launchDelay ?? 0)
        const launched: LaunchOutput = {
          pid: 1,
          run: RUN,
          port: launch.port,
          profileDir: options.dir + "/" + RUN + "/home/profile",
          log: options.dir + "/launch.log",
          loaderLog: options.dir + "/loader.log",
          injected: 1,
        }
        yield* Effect.promise(async () => {
          // When announced, nothing listens on the endpoint all the same.
          const devtools =
            "DevTools listening on ws://127.0.0.1:" +
            String(launch.port) +
            "/devtools/browser/fake\n"
          await Bun.write(launched.log, options.announce === false ? "starting\n" : devtools)
          await Bun.write(launched.loaderLog, "injected in app://-/index.html\n")
        })
        return launched
      }),
    stop: (run) =>
      Effect.promise(async () => {
        await options.onStop?.()
        events.push("stop " + run)
      }).pipe(
        Effect.andThen(
          options.stopFailure === undefined
            ? Effect.void
            : Effect.fail(new DesktopError({ message: options.stopFailure })),
        ),
      ),
  })
