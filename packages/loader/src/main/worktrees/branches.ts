import { Effect } from "effect"

import { unsafeConfig } from "./changes.ts"
import { conflict, oid, unavailable } from "./files.ts"
import { branchHead, checkIndex, git, type Git } from "./git.ts"

const invalid = () => "InvalidRequest" as const
const dirty = () => "Dirty" as const
const uncertain = () => "Unconfirmed" as const
const author = ["-c", "user.name=Codex Mod", "-c", "user.email=codex-mod@localhost"]
const trimmed = (output: string) => output.replace(/\r?\n$/u, "")

interface Repository {
  readonly run: Git
  readonly root: string
  readonly common: string
  readonly admin: string
  readonly head: string
}

/** Whether every commit reachable from the revision is also reachable from the target. */
const contains = (run: Git, cwd: string, revision: string, target: string) =>
  git(run, cwd, "rev-list", "--max-count=1", revision, "--not", target).pipe(
    Effect.map((output) => output === ""),
  )

// A merge driver runs a command chosen by the repository. Filters and hooks run on checkout.
const safeConfig = (run: Git, root: string, merges: boolean) =>
  Effect.gen(function* () {
    const keys = yield* git(run, root, "config", "--list", "--name-only", "-z")
    const driver = /^merge\..*\.driver$/iu
    if (keys.split("\0").some((key) => unsafeConfig.test(key) || (merges && driver.test(key))))
      return yield* Effect.fail("PermissionDenied" as const)
  })

// A missing object, a tree or a tag is refused before any reachability test.
const commits = (run: Git, root: string, revisions: readonly string[]) =>
  Effect.gen(function* () {
    const input = new TextEncoder().encode(revisions.join("\n") + "\n")
    const feed: Git = (args) => run(args, { input })
    const output = yield* git(feed, root, "cat-file", "--batch-check=%(objectname) %(objecttype)")
    const expected = revisions.map((revision) => revision + " commit").join("\n") + "\n"
    if (output !== expected) return yield* Effect.fail(invalid())
  })

const published = (run: Git, root: string, revision: string) =>
  git(
    run,
    root,
    "for-each-ref",
    "--count=1",
    "--contains",
    revision,
    "--format=%(refname)",
    "refs/heads/codex-mod/",
  ).pipe(Effect.map((output) => output.startsWith("refs/heads/codex-mod/")))

// The newest parent date makes the merge commit identical for every key of the same ticket.
const merge = (run: Git, root: string, current: string, revision: string) =>
  Effect.gen(function* () {
    const accept: Git = (args) => run(args, { accept: 1 })
    const raw = yield* git(
      accept,
      root,
      "merge-tree",
      "--write-tree",
      "--name-only",
      "-z",
      "--no-messages",
      current,
      revision,
    )
    const [tree, ...paths] = raw.split("\0")
    if (tree === undefined || !oid.test(tree)) return yield* Effect.fail(unavailable())
    if (paths.some((path) => path !== "")) return yield* Effect.fail(conflict())
    const dates = yield* git(run, root, "show", "-s", "--format=%ct", current, revision)
    const seconds = Math.max(...dates.trim().split(/\r?\n/u).map(Number))
    if (!Number.isSafeInteger(seconds) || seconds < 0) return yield* Effect.fail(unavailable())
    const dated: Git = (args) => run(args, { date: "@" + String(seconds) + " +0000" })
    const commit = yield* git(
      dated,
      root,
      ...author,
      "commit-tree",
      "--no-gpg-sign",
      tree,
      "-p",
      current,
      "-p",
      revision,
      "-m",
      "Start ticket from reviewed revision " + revision,
    )
    const id = trimmed(commit)
    return oid.test(id) ? id : yield* Effect.fail(unavailable())
  })

/**
 * Compute the first head of a ticket from its reviewed prerequisites without touching the
 * main checkout. Only unreferenced objects are written. The caller creates the branch.
 */
export const ticketBase = ({ run, root, head }: Repository, bases: readonly string[]) =>
  Effect.gen(function* () {
    const unique = [...new Set(bases)].toSorted()
    yield* commits(run, root, unique)
    const pending: string[] = []
    for (const revision of unique) {
      if (yield* contains(run, root, revision, head)) continue
      if (!(yield* published(run, root, revision))) return yield* Effect.fail(invalid())
      pending.push(revision)
    }
    if (pending.length > 0) yield* safeConfig(run, root, true)
    let current = head
    for (const revision of pending) {
      if (yield* contains(run, root, revision, current)) continue
      current = (yield* contains(run, root, current, revision))
        ? revision
        : yield* merge(run, root, current, revision)
    }
    return current
  })

const checkedOut = (run: Git, root: string) =>
  Effect.gen(function* () {
    // A detached HEAD exits with status 1 and no output.
    const accept: Git = (args) => run(args, { accept: 1 })
    const ref = yield* git(accept, root, "symbolic-ref", "--quiet", "--no-recurse", "HEAD")
    const head = yield* git(run, root, "rev-parse", "--verify", "HEAD^{commit}")
    return { ref: trimmed(ref), head: trimmed(head) }
  })

// Ignored files are allowed. Untracked files, hidden entries and pending operations are not.
const mainClean = ({ run, root, admin, common }: Repository) =>
  Effect.gen(function* () {
    const target = { run, root, cwd: root, common, branch: "" }
    yield* checkIndex(target, admin).pipe(Effect.mapError(dirty))
    const status = yield* git(
      run,
      root,
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignore-submodules=none",
    )
    if (status !== "") return yield* Effect.fail(dirty())
  })

// After a refused merge, HEAD must still be in place. A change made meanwhile reads as Dirty.
const unchanged = (repository: Repository, before: { ref: string; head: string }) =>
  Effect.gen(function* () {
    const after = yield* checkedOut(repository.run, repository.root).pipe(
      Effect.mapError(uncertain),
    )
    if (after.ref !== before.ref || after.head !== before.head)
      return yield* Effect.fail(uncertain())
    yield* mainClean(repository).pipe(
      Effect.mapError((code) => (code === "Dirty" ? code : uncertain())),
    )
  })

const fastForward = (repository: Repository, before: { ref: string; head: string }, to: string) =>
  Effect.gen(function* () {
    const { run, root } = repository
    const merged = yield* Effect.result(git(run, root, "merge", "--ff-only", "--quiet", to))
    const confirmed = yield* Effect.result(
      Effect.gen(function* () {
        const after = yield* checkedOut(run, root)
        if (after.ref !== before.ref || after.head !== to) return yield* Effect.fail(uncertain())
        yield* mainClean(repository)
      }),
    )
    if (confirmed._tag === "Success") return
    if (merged._tag === "Success") return yield* Effect.fail(uncertain())
    yield* unchanged(repository, before)
    return yield* Effect.fail(merged.failure === "Unconfirmed" ? uncertain() : unavailable())
  })

/**
 * Fast-forward the branch checked out in the main checkout to the reviewed ticket revision.
 * Nothing changes unless the checkout is clean and the ticket branch still points there.
 */
export const integrate = (repository: Repository, branch: string, revision: string) =>
  Effect.gen(function* () {
    const { run, root, common } = repository
    if ((yield* branchHead({ run, root, cwd: root, common, branch })) !== revision)
      return yield* Effect.fail(conflict())
    const before = yield* checkedOut(run, root)
    const name = before.ref.slice("refs/heads/".length)
    if (
      !before.ref.startsWith("refs/heads/") ||
      name.startsWith("codex-mod/") ||
      before.head !== repository.head
    )
      return yield* Effect.fail(conflict())
    yield* safeConfig(run, root, false)
    yield* mainClean(repository)
    const { head } = before
    if (yield* contains(run, root, revision, head))
      return { _tag: "Integrated", branch: name, head } as const
    if (!(yield* contains(run, root, head, revision))) return yield* Effect.fail(conflict())
    yield* fastForward(repository, before, revision)
    return { _tag: "Integrated", branch: name, head: revision } as const
  })
