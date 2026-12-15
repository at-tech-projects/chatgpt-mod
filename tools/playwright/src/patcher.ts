import { Effect, Schema } from "effect"

import { DesktopError } from "./errors.ts"
import { repositoryRoot } from "./platform.ts"

/** The fields of the launch output the harness relies on (docs/specs/patcher.md). */
const LaunchOutput = Schema.Struct({
  pid: Schema.Int,
  run: Schema.String,
  port: Schema.Int,
  profileDir: Schema.String,
  log: Schema.String,
  injected: Schema.Int,
  seeded: Schema.optionalKey(Schema.Array(Schema.String)),
})
type LaunchOutput = typeof LaunchOutput.Type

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

const patcher = (args: ReadonlyArray<string>) =>
  Effect.tryPromise({
    try: async () => {
      const child = Bun.spawn(
        [Bun.which("bun") ?? "bun", "run", "apps/patcher/src/main.ts", ...args],
        {
          cwd: repositoryRoot,
          stdin: "ignore",
          stdout: "pipe",
          stderr: "pipe",
        },
      )
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ])
      return { stdout, stderr, code }
    },
    catch: (error) => new DesktopError({ message: "patcher did not start: " + String(error) }),
  })

/** Launches a disposable copy through the patcher, the only component allowed to start it. */
export const launchCopy = (options: {
  readonly port: number
  readonly seed: string
  readonly examples: boolean
}) =>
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
    const { stdout, stderr, code } = yield* patcher(args)
    const decoded = Schema.decodeUnknownOption(LaunchOutput)(lastJsonObject(stdout))
    if (code !== 0 || decoded._tag === "None")
      return yield* new DesktopError({
        message: "launch failed (" + String(code) + ")\n" + (stderr || stdout).trim(),
      })
    return decoded.value
  })

/** Stops this run only. Other copies, including a developer's own, stay open. */
export const stopCopy = (run: string) =>
  Effect.gen(function* () {
    const { stdout, stderr, code } = yield* patcher(["stop", "--run", run])
    if (code !== 0)
      return yield* new DesktopError({
        message:
          "stop --run " + run + " failed (" + String(code) + ")\n" + (stderr || stdout).trim(),
      })
    return lastJsonObject(stdout)
  })
