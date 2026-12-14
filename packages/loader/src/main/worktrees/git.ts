import { execFile } from "node:child_process"
import { dirname, join, resolve } from "node:path"

import { Config, Effect } from "effect"

import { digest } from "../persistence/digest.ts"
import { localPath } from "../persistence/local-path.ts"
import { absent, conflict, gitfile, identity, oid, samePath, unavailable } from "./files.ts"

type GitFailure = "Unavailable" | "Unconfirmed"
interface GitOptions {
  readonly input?: Uint8Array
  readonly index?: string
  /** Fixed author and committer date, so that the same merge always yields the same commit. */
  readonly date?: string
  /** One more exit status that still returns the output, such as 1 for a merge with conflicts. */
  readonly accept?: number
}
type Output = Effect.Effect<string, GitFailure>
export type Git = (args: readonly string[], options?: GitOptions) => Output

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
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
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

const config = [
  "core.hooksPath=/dev/null",
  "hook.post-checkout.enabled=false",
  "hook.reference-transaction.enabled=false",
  "hook.post-index-change.enabled=false",
  "gc.auto=0",
  "core.longpaths=true",
  "core.excludesFile=/dev/null",
  "core.attributesFile=/dev/null",
  "core.fsmonitor=false",
  "core.untrackedCache=false",
  "submodule.recurse=false",
].flatMap((setting) => ["-c", setting])

export const git = (run: Git, cwd: string, ...args: readonly string[]) =>
  run(["--no-optional-locks", ...config, "-C", cwd, ...args])

const lines = (output: string) => output.replace(/\r?\n$/u, "").split(/\r?\n/u)

const inspect = (run: Git, cwd: string) =>
  Effect.gen(function* () {
    const output = yield* git(
      run,
      cwd,
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--git-common-dir",
      "--git-dir",
      "--verify",
      "HEAD^{commit}",
    )
    const [top, common, admin, head, ...rest] = lines(output)
    if (
      top === undefined ||
      common === undefined ||
      admin === undefined ||
      head === undefined ||
      rest.length > 0 ||
      ![top, common, admin].every(localPath) ||
      !samePath(top, cwd) ||
      !oid.test(head)
    )
      return yield* Effect.fail(conflict())
    return { common: resolve(common), admin: resolve(admin), head }
  })

export const repository = (run: Git, root: string) =>
  Effect.gen(function* () {
    const directory = yield* identity(root)
    const { common, admin, head } = yield* inspect(run, root)
    if (
      samePath(admin, common)
        ? !samePath(common, join(root, ".git"))
        : !samePath(dirname(admin), join(common, "worktrees"))
    )
      return yield* Effect.fail(conflict())
    const shared = yield* identity(common)
    const registry = join(common, "worktrees")
    if (!(yield* absent(registry))) yield* identity(registry)
    const id = digest(directory, shared, admin === common ? shared : yield* identity(admin))
    return { run, root, common, admin, head, id }
  })

export interface Target {
  readonly run: Git
  readonly root: string
  readonly cwd: string
  readonly common: string
  readonly branch: string
}

export const branchHead = (target: Target) =>
  Effect.gen(function* () {
    const ref = "refs/heads/" + target.branch
    const raw = yield* git(
      target.run,
      target.root,
      "for-each-ref",
      "--format=%(refname) %(objectname) %(objecttype) %(symref)",
      ref,
    )
    if (raw === "") return null
    const [name, head, type, symref, ...extra] = raw.replace(/\r?\n$/u, "").split(" ")
    if (
      name !== ref ||
      head === undefined ||
      !oid.test(head) ||
      type !== "commit" ||
      symref !== "" ||
      extra.length > 0
    )
      return yield* Effect.fail(conflict())
    return head
  })

const parseEntry = (entry: string) => {
  const [path, ...fields] = entry.split("\0")
  if (path === undefined || !path.startsWith("worktree ") || !localPath(path.slice(9))) return null
  return { dir: resolve(path.slice(9)), fields }
}

/** Exactly one matching path and branch, with no locked/prunable/detached attributes. */
export const registration = (target: Target, head: string | null) =>
  Effect.gen(function* () {
    const { run, root, cwd, branch } = target
    const output = yield* git(run, root, "worktree", "list", "--porcelain", "-z")
    if (!output.endsWith("\0\0")) return yield* Effect.fail(conflict())
    const ref = "branch refs/heads/" + branch
    let matches = 0
    let foundRoot = false
    for (const entry of output.slice(0, -2).split("\0\0").map(parseEntry)) {
      if (entry === null) return yield* Effect.fail(conflict())
      const { dir, fields } = entry
      if (samePath(dir, root)) foundRoot = true
      const match = samePath(dir, cwd)
      if (!match && !fields.some((field) => field.toLowerCase() === ref)) continue
      if (head === null || !match || fields.join("\0") !== "HEAD " + head + "\0" + ref)
        return yield* Effect.fail(conflict())
      matches++
    }
    if (!foundRoot || matches !== Number(head !== null)) return yield* Effect.fail(conflict())
  })

export const verify = (target: Target, expected: string | null) =>
  Effect.gen(function* () {
    const { run, cwd, common, branch } = target
    const slot = yield* identity(dirname(cwd))
    const directory = yield* identity(cwd)
    const { admin, pointer } = yield* gitfile(cwd, common)
    const proof = digest(directory, pointer)
    if (expected !== null && expected !== proof) return yield* Effect.fail(conflict())
    const checkout = yield* inspect(run, cwd)
    if (!samePath(checkout.common, common) || !samePath(checkout.admin, admin))
      return yield* Effect.fail(conflict())
    const ref = yield* git(run, cwd, "symbolic-ref", "--quiet", "--no-recurse", "HEAD")
    if (ref.replace(/\r?\n$/u, "") !== "refs/heads/" + branch) return yield* Effect.fail(conflict())
    yield* registration(target, checkout.head)
    if ((yield* branchHead(target)) !== checkout.head) return yield* Effect.fail(conflict())
    return {
      proof,
      directory: digest(slot, directory),
      admin: checkout.admin,
      ready: { _tag: "Ready", cwd, branch, head: checkout.head } as const,
    }
  })

export const checkIndex = (target: Target, admin: string, locked = false) =>
  Effect.gen(function* () {
    const { run, cwd } = target
    // Skip-worktree and assume-unchanged entries can hide edits from status.
    const files = yield* git(run, cwd, "ls-files", "-v", "-z")
    if (
      files !== "" &&
      (!files.endsWith("\0") ||
        files
          .slice(0, -1)
          .split("\0")
          .some((line) => !line.startsWith("H ")))
    )
      return yield* Effect.fail("Dirty" as const)
    for (const name of [
      "locked",
      ...(locked ? [] : ["index.lock"]),
      "MERGE_HEAD",
      "CHERRY_PICK_HEAD",
      "REVERT_HEAD",
      "sequencer",
      "rebase-apply",
      "rebase-merge",
      "BISECT_LOG",
    ]) {
      if (!(yield* absent(join(admin, name)))) return yield* Effect.fail(conflict())
    }
  })

export const clean = (target: Target, admin: string) =>
  Effect.gen(function* () {
    const { run, cwd } = target
    yield* checkIndex(target, admin)
    const status = yield* git(
      run,
      cwd,
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignored",
      "--ignore-submodules=none",
    )
    if (status !== "") return yield* Effect.fail("Dirty" as const)
  })
