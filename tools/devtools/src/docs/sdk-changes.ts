import { Effect, Path, Stream } from "effect"
import { ChildProcess } from "effect/process"

import { DocumentationError } from "./errors.ts"

const manifest = "packages/sdk/package.json"
const paths = ["packages/sdk/src", manifest, "docs/specs", "docs/sdk"]

const git = (root: string, args: readonly string[]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const path = yield* Path.Path
      const child = yield* ChildProcess.make(
        "git",
        ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args, "--", ...paths],
        {
          cwd: root,
          stdin: "ignore",
          stderr: "ignore",
          extendEnv: true,
          env: {
            GIT_CONFIG_GLOBAL: path.sep === "\\" ? "NUL" : "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_NO_LAZY_FETCH: "1",
          },
        },
      )
      const output = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString)
      if ((yield* child.exitCode) !== 0) {
        return yield* new DocumentationError({
          message: `Cannot check SDK changes with git ${args.join(" ")}`,
        })
      }
      return output.split("\0").filter(Boolean)
    }),
  )

/** Compare the index or the working copy (including untracked files) to a Git tree. */
export const checkSdkDocs = (root: string, { base = "HEAD", staged = false } = {}, run = git) =>
  Effect.gen(function* () {
    const diff = yield* run(root, [
      "diff",
      ...(staged ? ["--cached"] : []),
      "--name-status",
      "-z",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      "--end-of-options",
      `${base}^{tree}`,
    ])
    const added = staged
      ? []
      : yield* run(root, ["ls-files", "--others", "--exclude-standard", "-z"])
    // With rename detection off, each tracked change is a status followed by one path.
    const changed = diff.filter((_, index) => index % 2 === 1)
    const source = [...changed, ...added].find(
      (file) => file === manifest || file.startsWith("packages/sdk/src/"),
    )
    if (source === undefined) return
    const updated = changed.filter((_, index) => diff[index * 2] !== "D")
    if (![...updated, ...added].some((file) => /^docs\/(?:specs|sdk)\/.+\.md$/iu.test(file))) {
      return yield* new DocumentationError({
        message: `${source} changed against ${base}. ${staged ? "Stage" : "Update"} Markdown in docs/specs or docs/sdk.`,
      })
    }
  })
