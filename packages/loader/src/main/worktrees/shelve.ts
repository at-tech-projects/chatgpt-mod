import { unlink } from "node:fs/promises"
import { join } from "node:path"

import { Effect } from "effect"

import { unsafeConfig } from "./changes.ts"
import { conflict, oid, type Receipt, stillOwned, unavailable } from "./files.ts"
import { checkIndex, clean, git, type Git, type Target, verify } from "./git.ts"

type Lease = Target & { readonly file: string; readonly receipt: Receipt }
const dirty = () => "Dirty" as const
const uncertain = () => "Unconfirmed" as const
const author = ["-c", "user.name=Codex Mod", "-c", "user.email=codex-mod@localhost"]
const trimmed = (output: string) => output.replace(/\r?\n$/u, "")
const visible = /^[^\p{Cc}\s](?:[^\p{Cc}]{0,510}[^\p{Cc}\s])?$/u

const entries = (output: string) => (output === "" ? [] : output.slice(0, -1).split("\0"))

// Ignored files and nested repositories cannot be saved without loss. Refuse before any change.
const inspectChanges = ({ run, cwd }: Lease) =>
  Effect.gen(function* () {
    const keys = yield* git(run, cwd, "config", "--list", "--name-only", "-z")
    if (keys.split("\0").some((key) => unsafeConfig.test(key)))
      return yield* Effect.fail("PermissionDenied" as const)
    const status = yield* git(
      run,
      cwd,
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignored",
      "--ignore-submodules=none",
      "--no-renames",
    )
    if (status !== "" && !status.endsWith("\0")) return yield* Effect.fail(conflict())
    const lines = entries(status)
    if (lines.some((line) => line.startsWith("!! ") || line.endsWith("/")))
      return yield* Effect.fail(dirty())
  })

// A private index records every tracked change and untracked file without touching the
// checkout's own index. Git reads the files once. Objects without a ref may remain on refusal.
const snapshot = (lease: Lease, admin: string, head: string) =>
  Effect.gen(function* () {
    const { run, cwd } = lease
    const index = join(admin, "codex-mod-shelve")
    const pinned: Git = (args, options) =>
      run(["--git-dir=" + admin, "--work-tree=" + cwd, ...args], { ...options, index })
    return yield* Effect.gen(function* () {
      yield* git(pinned, cwd, "read-tree", head)
      yield* git(pinned, cwd, "add", "--all", "--", ".")
      const tree = trimmed(yield* git(pinned, cwd, "write-tree"))
      // Nothing may remain outside the private index, neither an edit nor a new file.
      const edits = yield* git(pinned, cwd, "diff-files", "--name-only", "-z")
      const others = yield* git(pinned, cwd, "ls-files", "--others", "--exclude-standard", "-z")
      if (!oid.test(tree) || edits !== "" || others !== "") return yield* Effect.fail(conflict())
      return tree
    }).pipe(Effect.ensuring(Effect.promise(() => unlink(index).catch(() => null))))
  })

// The committer date of the base keeps a repeated request on the same files idempotent.
const record = (lease: Lease, head: string, tree: string) =>
  Effect.gen(function* () {
    const { run, cwd, branch } = lease
    const seconds = trimmed(yield* git(run, cwd, "show", "-s", "--format=%ct", head))
    if (!/^\d+$/u.test(seconds)) return yield* Effect.fail(unavailable())
    const dated: Git = (args) => run(args, { date: "@" + seconds + " +0000" })
    const message = "Save uncommitted changes of a ticket attempt"
    const raw = yield* git(
      dated,
      cwd,
      ...author,
      "commit-tree",
      "--no-gpg-sign",
      tree,
      "-p",
      head,
      "-m",
      message,
    )
    const revision = trimmed(raw)
    if (!oid.test(revision)) return yield* Effect.fail(unavailable())
    const ref =
      "refs/codex-mod/saved/" + branch.slice("codex-mod/".length) + "/" + revision.slice(0, 16)
    const listed = yield* git(run, cwd, "for-each-ref", "--format=%(objectname)", ref)
    if (listed === "") yield* git(run, cwd, "update-ref", "--no-deref", ref, revision, "")
    else if (trimmed(listed) !== revision) return yield* Effect.fail(conflict())
    const names = yield* git(
      run,
      cwd,
      "diff-tree",
      "-r",
      "--name-only",
      "--no-renames",
      "-z",
      head,
      revision,
    )
    const paths = entries(names)
    return {
      revision,
      base: head,
      ref,
      paths: paths.filter((path) => visible.test(path)).slice(0, 64),
      total: paths.length,
    }
  })

/**
 * Save the uncommitted changes of an active checkout on refs/codex-mod/saved/, then restore it
 * to its branch head. The caller guarantees that the agent is at rest.
 */
export const shelve = (lease: Lease) =>
  Effect.gen(function* () {
    const { receipt, run, cwd, file } = lease
    if (receipt.phase !== "active" || receipt.proof === null) return yield* Effect.fail(conflict())
    const { ready, admin } = yield* verify(lease, receipt.proof)
    yield* stillOwned(file, receipt)
    const current = yield* Effect.result(clean(lease, admin))
    if (current._tag === "Success") return { _tag: "Shelved", saved: null } as const
    if (current.failure !== "Dirty") return yield* Effect.fail(current.failure)
    yield* checkIndex(lease, admin)
    yield* inspectChanges(lease)
    const tree = yield* snapshot(lease, admin, ready.head)
    const saved = yield* record(lease, ready.head, tree)
    return yield* Effect.gen(function* () {
      // Every change is now reachable from the dedicated ref. Only then restore the checkout.
      if (
        trimmed(yield* git(run, cwd, "rev-parse", "--verify", saved.revision + "^{tree}")) !== tree
      )
        return yield* Effect.fail(uncertain())
      yield* git(run, cwd, "reset", "--hard", "--quiet", ready.head)
      yield* git(run, cwd, "clean", "-f", "-d", "--quiet")
      const after = yield* verify(lease, receipt.proof)
      if (after.ready.head !== ready.head) return yield* Effect.fail(uncertain())
      yield* clean(lease, after.admin)
      yield* stillOwned(file, receipt)
      return { _tag: "Shelved", saved } as const
    }).pipe(Effect.mapError(uncertain))
  })
