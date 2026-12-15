import { Context, Duration, Effect, Layer, Schema } from "effect"

import { DesktopError } from "./errors.ts"
import { repositoryRoot } from "./platform.ts"

/** The fields of the launch output the harness relies on (docs/specs/patcher.md). */
const LaunchOutput = Schema.Struct({
  pid: Schema.Int,
  run: Schema.String,
  port: Schema.Int,
  profileDir: Schema.String,
  log: Schema.String,
  loaderLog: Schema.String,
  injected: Schema.Int,
  seeded: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type LaunchOutput = typeof LaunchOutput.Type

export interface LaunchOptions {
  readonly port: number
  readonly seed: string
  readonly examples: boolean
}

/** A launch waits for the window of the copy (docs/specs/patcher.md): bounded all the same. */
export const LAUNCH_TIMEOUT_MS = 150_000
export const STOP_TIMEOUT_MS = 60_000
/**
 * Time left to a patcher command after SIGTERM, before SIGKILL. An interrupted launch stops the
 * run it spawned with the same work as stop --run, so it gets the same bound.
 */
const INTERRUPT_GRACE_MS = STOP_TIMEOUT_MS

/** The longest a patcher command with this timeout lasts: the timeout, then the grace. */
export const commandBound = (timeoutMs: number) => timeoutMs + INTERRUPT_GRACE_MS

/**
 * The patcher CLI, the only component allowed to start and stop the copy. Tests replace it
 * with a fake layer.
 */
export class Patcher extends Context.Service<
  Patcher,
  {
    readonly launch: (options: LaunchOptions) => Effect.Effect<LaunchOutput, DesktopError>
    /** Stops this run only. Other copies, including a developer's own, stay open. */
    readonly stop: (run: string) => Effect.Effect<void, DesktopError>
  }
>()("@chatgpt-mod/playwright/Patcher") {}

/** The CLI prints one indented JSON object, possibly after log lines. */
export const lastJsonObject = (stdout: string): unknown => {
  const end = stdout.lastIndexOf("\n}")
  if (end < 0) return undefined
  const start = stdout.lastIndexOf("\n{", end)
  const text = stdout.slice(Math.max(0, start), end + 2).trim()
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * Runs a command to its end, or stops it with SIGTERM after `timeoutMs`, then SIGKILL
 * `graceMs` later. Interrupted this way, a disposable launch stops the run it spawned when it
 * finishes within the grace. It printed the id of that run on stderr as soon as the copy started
 * (docs/specs/patcher.md), so stop --run <id> can still stop it otherwise.
 */
export const runCommand = (
  command: ReadonlyArray<string>,
  timeoutMs: number,
  graceMs: number = INTERRUPT_GRACE_MS,
) =>
  Effect.gen(function* () {
    const { child, output } = yield* Effect.try({
      try: () => {
        const spawned = Bun.spawn([...command], {
          cwd: repositoryRoot,
          stdin: "ignore",
          stdout: "pipe",
          stderr: "pipe",
        })
        // Read while waiting, so that a full pipe never blocks the command.
        const read = Promise.all([
          new Response(spawned.stdout).text(),
          new Response(spawned.stderr).text(),
        ])
        return { child: spawned, output: read }
      },
      catch: (error) => new DesktopError({ message: "patcher did not start: " + String(error) }),
    })
    const exited = Effect.promise(() => child.exited)
    const stopAfter = (ms: number, signal: NodeJS.Signals) =>
      Effect.timeoutOrElse({
        duration: Duration.millis(ms),
        orElse: () =>
          Effect.sync(() => {
            child.kill(signal)
          }).pipe(Effect.as(true)),
      })
    const timedOut = yield* exited.pipe(Effect.as(false), stopAfter(timeoutMs, "SIGTERM"))
    if (timedOut) yield* exited.pipe(Effect.as(false), stopAfter(graceMs, "SIGKILL"), Effect.ignore)
    const code = yield* exited
    const [stdout, stderr] = yield* Effect.promise(() => output)
    return { stdout, stderr, code, timedOut }
  })

/** Runs the patcher CLI with the Bun executable of this process, like the tools/visual commands. */
const patcher = (args: ReadonlyArray<string>, timeoutMs: number) =>
  runCommand([Bun.argv[0] ?? "bun", "run", "apps/patcher/src/main.ts", ...args], timeoutMs)

const outputOf = (result: { readonly stdout: string; readonly stderr: string }) =>
  (result.stderr || result.stdout).trim()

/**
 * The failure of a launch interrupted after its timeout. It keeps both outputs: stderr names the
 * run the patcher spawned, which may still be open if stopping it failed too.
 */
export const launchTimeoutError = (result: { readonly stdout: string; readonly stderr: string }) =>
  new DesktopError({
    message:
      "launch did not finish within " +
      String(LAUNCH_TIMEOUT_MS / 1000) +
      " s and was interrupted. The patcher stops the run it spawned when it finishes within " +
      String(INTERRUPT_GRACE_MS / 1000) +
      " s. If bun run codex-mod status still lists that run, stop it with stop --run <id>.\n" +
      [result.stderr.trim(), result.stdout.trim()].filter((text) => text !== "").join("\n"),
  })

const launchCopy = (options: LaunchOptions) =>
  Effect.gen(function* () {
    const args = [
      "launch",
      "--dev",
      "--automation",
      "--debug-port",
      String(options.port),
      "--seed",
      options.seed,
      ...(options.examples ? ["--examples"] : []),
    ]
    const result = yield* patcher(args, LAUNCH_TIMEOUT_MS)
    if (result.timedOut) return yield* launchTimeoutError(result)
    const decoded = Schema.decodeUnknownOption(LaunchOutput)(lastJsonObject(result.stdout))
    if (result.code !== 0 || decoded._tag === "None")
      return yield* new DesktopError({
        message: "launch failed (" + String(result.code) + ")\n" + outputOf(result),
      })
    return decoded.value
  })

const stopCopy = (run: string) =>
  Effect.gen(function* () {
    const result = yield* patcher(["stop", "--run", run], STOP_TIMEOUT_MS)
    if (result.code !== 0 || result.timedOut)
      return yield* new DesktopError({
        message:
          "stop --run " +
          run +
          (result.timedOut ? " timed out" : " failed (" + String(result.code) + ")") +
          "\n" +
          outputOf(result),
      })
  })

/** The real patcher, run from the repository with the current Bun. */
export const PatcherLive = Layer.succeed(Patcher, { launch: launchCopy, stop: stopCopy })
