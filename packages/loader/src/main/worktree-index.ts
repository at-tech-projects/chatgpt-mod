import { constants, copyFile, rename, unlink } from "node:fs/promises"
import { dirname, join } from "node:path"

import { Effect } from "effect"

import type { snapshot } from "./worktree-changes.ts"
import { conflict, fileVersion, oid, unavailable } from "./worktree-files.ts"
import { git, type Git, type Target } from "./worktree-git.ts"

type Snapshot = Effect.Success<ReturnType<typeof snapshot>>
interface Index {
  readonly path: string
  readonly original: string
  version: string
}

export const unchanged = (lock: Index) =>
  Effect.gen(function* () {
    if (
      (yield* fileVersion(lock.path)) !== lock.version ||
      (yield* fileVersion(join(dirname(lock.path), "index"))) !== lock.original
    )
      return yield* Effect.fail(conflict())
  })

// Reserve only the linked worktree's index. Git writes its private copy through index.lock.lock.
export const withIndex = <A, E>(admin: string, use: (lock: Index) => Effect.Effect<A, E>) => {
  const index = join(admin, "index")
  const lock = join(admin, "index.lock")
  return Effect.acquireUseRelease(
    Effect.gen(function* () {
      const original = yield* fileVersion(index)
      yield* Effect.tryPromise({
        try: () => copyFile(index, lock, constants.COPYFILE_EXCL),
        catch: conflict,
      })
      return { path: lock, original, version: yield* fileVersion(lock) }
    }),
    use,
    ({ version }, exit) =>
      exit._tag === "Success"
        ? Effect.void
        : fileVersion(lock).pipe(
            Effect.filterOrFail((actual) => actual === version, conflict),
            Effect.andThen(Effect.tryPromise(() => unlink(lock))),
            Effect.ignore,
          ),
  )
}

const objectId = (output: string) => {
  const id = output.replace(/\r?\n$/u, "")
  return oid.test(id) ? Effect.succeed(id) : Effect.fail(conflict())
}

// Pin writes to the verified admin directory even if the checkout's gitfile is replaced.
const pinned =
  (target: Target, lock: string, input?: Uint8Array): Git =>
  (args) =>
    target.run(
      ["--git-dir=" + dirname(lock), "--work-tree=" + target.cwd, ...args],
      input === undefined ? { index: lock } : { index: lock, input },
    )

const writeBlobs = (target: Target, lock: string, data: Snapshot) =>
  Effect.gen(function* () {
    let records = ""
    const changes = new Map<string, string>()
    for (const { path, mode, bytes, previous } of data.entries) {
      const feed = pinned(target, lock, bytes)
      const raw = yield* git(feed, target.cwd, "hash-object", "--no-filters", "-w", "--stdin")
      const blob = yield* objectId(raw)
      records += mode + " " + blob + "\t" + path + "\0"
      const added = previous === undefined
      const oldMode = added ? "000000" : mode
      const oldBlob = previous ?? "0".repeat(blob.length)
      const header = [":" + oldMode, mode, oldBlob, blob, added ? "A" : "M"].join(" ")
      changes.set(path, header + "\0" + path + "\0")
    }
    const diff = data.paths
      .toSorted()
      .map((path) => changes.get(path))
      .join("")
    return { input: new TextEncoder().encode(records), diff }
  })

// Feed the captured bytes over stdin. Git never stages a directory or reopens an agent path.
const prepareTree = (target: Target, lock: Index, base: string, data: Snapshot) =>
  Effect.gen(function* () {
    const { cwd } = target
    const isolated = pinned(target, lock.path)
    yield* unchanged(lock)
    yield* git(isolated, cwd, "read-tree", "--no-recurse-submodules", base)
    lock.version = yield* fileVersion(lock.path)
    const { input, diff } = yield* writeBlobs(target, lock.path, data)
    const update = pinned(target, lock.path, input)
    yield* unchanged(lock)
    yield* git(update, cwd, "update-index", "--add", "-z", "--index-info")
    lock.version = yield* fileVersion(lock.path)
    const tree = yield* objectId(yield* git(isolated, cwd, "write-tree"))
    lock.version = yield* fileVersion(lock.path)
    const actual = yield* git(
      isolated,
      cwd,
      "diff-tree",
      "--no-ext-diff",
      "--no-renames",
      "--no-commit-id",
      "--raw",
      "--no-abbrev",
      "-r",
      "-z",
      base,
      tree,
    )
    if (actual !== diff) return yield* Effect.fail(conflict())
    return tree
  })

export const prepare = (
  target: Target,
  lock: Index,
  base: string,
  data: Snapshot,
  message: string,
) =>
  Effect.gen(function* () {
    const tree = yield* prepareTree(target, lock, base, data)
    const revision = yield* git(
      pinned(target, lock.path),
      target.cwd,
      "-c",
      "user.name=Codex Mod",
      "-c",
      "user.email=codex-mod@localhost",
      "commit-tree",
      "--no-gpg-sign",
      tree,
      "-p",
      base,
      "-m",
      message,
    )
    return yield* objectId(revision)
  })

export const publish = (target: Target, lock: Index, base: string, revision: string) =>
  Effect.gen(function* () {
    const { cwd, branch } = target
    yield* unchanged(lock)
    yield* git(
      pinned(target, lock.path),
      cwd,
      "update-ref",
      "--no-deref",
      "refs/heads/" + branch,
      revision,
      base,
    )
    yield* unchanged(lock)
    yield* Effect.tryPromise({
      try: () => rename(lock.path, join(dirname(lock.path), "index")),
      catch: unavailable,
    })
  })
