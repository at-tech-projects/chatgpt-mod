import { execFile } from "node:child_process"

import { Config, Effect } from "effect"

import { unavailable } from "./files.ts"

type GitFailure = "Unavailable" | "Unconfirmed"
interface GitOptions {
  readonly input?: Uint8Array
  readonly index?: string
  /** Fixed author and committer date, so that the same merge always yields the same commit. */
  readonly date?: string
  /** One more exit status that still returns the output, such as 1 for a merge with conflicts. */
  readonly accept?: number
  /** Read the person's global and system settings. Only for reading line-ending settings. */
  readonly user?: boolean
}
type Output = Effect.Effect<string, GitFailure>
export type Git = (args: readonly string[], options?: GitOptions) => Output

const variable = (name: string) => Config.String(name).pipe(Config.withDefault(""))

// Git finds the global settings through these variables, depending on the platform.
const userHome = Effect.gen(function* () {
  return {
    HOME: yield* variable("HOME"),
    USERPROFILE: yield* variable("USERPROFILE"),
    HOMEDRIVE: yield* variable("HOMEDRIVE"),
    HOMEPATH: yield* variable("HOMEPATH"),
    XDG_CONFIG_HOME: yield* variable("XDG_CONFIG_HOME"),
  }
})

/** No inherited GIT_DIR, alternate index, injected config or interactive/network fallback. */
const environment = (options?: GitOptions) =>
  Effect.gen(function* () {
    return {
      // Effect's environment provider preserves the casing of Windows' Path key.
      PATH: yield* Config.NonEmptyString("PATH").pipe(
        Config.orElse(() => Config.NonEmptyString("Path")),
      ),
      SystemRoot: yield* Config.String("SystemRoot").pipe(
        Config.orElse(() => Config.String("SYSTEMROOT")),
        Config.withDefault(""),
      ),
      TEMP: yield* Config.String("TEMP").pipe(Config.withDefault("")),
      ...(options?.user === true
        ? yield* userHome
        : { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" }),
      GIT_ATTR_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_NO_LAZY_FETCH: "1",
      GIT_NO_REPLACE_OBJECTS: "1",
      GIT_LITERAL_PATHSPECS: "1",
      GIT_ALLOW_PROTOCOL: "",
      GIT_INDEX_FILE: options?.index,
      GIT_AUTHOR_DATE: options?.date,
      GIT_COMMITTER_DATE: options?.date,
    }
  })

export const runGit: Git = (args, options) =>
  Effect.gen(function* () {
    const env = yield* environment(options)
    return yield* Effect.callback<string, GitFailure>((resume) => {
      const [verb, operation] = args.slice(args.indexOf("-C") + 2)
      const action = verb === "worktree" ? operation : undefined
      const child = execFile(
        "git",
        args,
        { env, shell: false, windowsHide: true, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => {
          if (
            error !== null &&
            action === "remove" &&
            (error.killed === true || typeof error.code !== "number")
          ) {
            resume(Effect.fail("Unconfirmed"))
            return
          }
          // An unreadable directory can produce only a warning and an empty status.
          const warning = action !== "add" && action !== "remove" && stderr !== ""
          const accepted =
            error === null || (options?.accept !== undefined && error.code === options.accept)
          resume(accepted && !warning ? Effect.succeed(stdout) : Effect.fail(unavailable()))
        },
      )
      child.stdin?.on("error", () => {
        resume(Effect.fail("Unconfirmed"))
      })
      child.stdin?.end(options?.input)
    })
  }).pipe(Effect.mapError((cause) => (cause === "Unconfirmed" ? cause : unavailable())))
