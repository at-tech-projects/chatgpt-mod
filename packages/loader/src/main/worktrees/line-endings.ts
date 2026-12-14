import { Effect } from "effect"

import { git, type Git } from "./git.ts"

const keys = "^core\\.(autocrlf|eol)$"
const valid: Readonly<Record<string, RegExp>> = {
  "core.autocrlf": /^(?:true|false|input)$/iu,
  "core.eol": /^(?:lf|crlf|native)$/iu,
}

/** Parse `git config --get-regexp` output, keeping only valid line-ending settings. */
export const lineEndingSettings = (output: string) => {
  const found = new Map<string, string>()
  for (const line of output.split(/\r?\n/u)) {
    const [key = "", value = "", ...rest] = line.trim().split(/\s+/u)
    const name = key.toLowerCase()
    if (rest.length === 0 && valid[name]?.test(value) === true) found.set(name, value.toLowerCase())
  }
  return found
}

// Exit status 1 means that no setting matched.
const read = (run: Git, scope: readonly string[]) => {
  const user: Git = (args) => run(args, { accept: 1, user: true })
  return user(["config", ...scope, "--get-regexp", keys]).pipe(
    Effect.map(lineEndingSettings),
    Effect.orElseSucceed(() => new Map<string, string>()),
  )
}

/**
 * The host ignores the person's global and system Git settings. Line endings are the exception:
 * without them, files saved or restored by the host would not match the person's own commits.
 * A value set by the repository itself always wins, so only missing keys are imported.
 */
export const withLineEndings = (run: Git, root: string) =>
  Effect.gen(function* () {
    const system = yield* read(run, ["--system"])
    const global = yield* read(run, ["--global"])
    const accept: Git = (args) => run(args, { accept: 1 })
    const local = yield* git(accept, root, "config", "--local", "--get-regexp", keys).pipe(
      Effect.map(lineEndingSettings),
      Effect.orElseSucceed(() => new Map<string, string>()),
    )
    const imported = new Map([...system, ...global])
    for (const key of local.keys()) imported.delete(key)
    if (imported.size === 0) return run
    const flags = [...imported].flatMap(([key, value]) => ["-c", key + "=" + value])
    const lined: Git = (args, options) => run([...flags, ...args], options)
    return lined
  })
