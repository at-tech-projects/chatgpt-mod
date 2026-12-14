import { unlink } from "node:fs/promises"
import { dirname, join } from "node:path"

import { Effect, Schema } from "effect"

import { publishStorageFile, readStorageFile } from "../persistence/storage-files.ts"
import { unsafeConfig } from "./changes.ts"
import { conflict, oid, type Receipt, stillOwned, unavailable } from "./files.ts"
import { checkIndex, clean, git, type Git, type Target, verify } from "./git.ts"

export type Lease = Target & { readonly file: string; readonly receipt: Receipt }
const dirty = () => "Dirty" as const
const uncertain = () => "Unconfirmed" as const
const author = ["-c", "user.name=Codex Mod", "-c", "user.email=codex-mod@localhost"]
export const trimmed = (output: string) => output.replace(/\r?\n$/u, "")
const visible = /^[^\p{Cc}\s](?:[^\p{Cc}]{0,510}[^\p{Cc}\s])?$/u
export const saveMessage = "Save uncommitted changes of a ticket attempt"

export const entries = (output: string) => (output === "" ? [] : output.slice(0, -1).split("\0"))

export const savedRef = (branch: string, revision: string) =>
  "refs/codex-mod/saved/" + branch.slice("codex-mod/".length) + "/" + revision.slice(0, 16)

/** Paths shown to clients: at most 64 printable paths and the total count. */
export const listed = (paths: readonly string[]) => ({
  paths: paths.filter((path) => visible.test(path)).slice(0, 64),
  total: paths.length,
})

export const refuseUnsafeConfig = ({ run, cwd }: Pick<Target, "run" | "cwd">) =>
  Effect.gen(function* () {
    const keys = yield* git(run, cwd, "config", "--list", "--name-only", "-z")
    if (keys.split("\0").some((key) => unsafeConfig.test(key)))
      return yield* Effect.fail("PermissionDenied" as const)
  })

// Ignored files and nested repositories cannot be saved without loss. Refuse before any change.
const inspectChanges = (lease: Lease) =>
  Effect.gen(function* () {
    const { run, cwd } = lease
    yield* refuseUnsafeConfig(lease)
    const status = yield* git(
      run,
      cwd,
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignored=matching",
      "--ignore-submodules=none",
      "--no-renames",
    )
    if (status !== "" && !status.endsWith("\0")) return yield* Effect.fail(conflict())
    const lines = entries(status)
    if (lines.some((line) => line.startsWith("!! ") || line.endsWith("/")))
      return yield* Effect.fail(dirty())
  })

/**
 * Record every tracked change and untracked file of the checkout in a tree, through a private
 * index. The checkout's own index and files are untouched. Objects without a ref may remain.
 */
export const workingTree = (lease: Lease, admin: string, head: string) =>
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

export const treeOf = (run: Git, cwd: string, revision: string) =>
  git(run, cwd, "rev-parse", "--verify", revision + "^{tree}").pipe(
    Effect.map(trimmed),
    Effect.filterOrFail((tree) => oid.test(tree), unavailable),
  )

const changedPaths = (run: Git, cwd: string, from: string, to: string) =>
  git(run, cwd, "diff-tree", "-r", "--name-only", "--no-renames", "-z", from, to).pipe(
    Effect.map(entries),
  )

/** Describe a saved commit whose single parent is `base`. */
export const describeSaved = (
  lease: Pick<Lease, "run" | "cwd" | "branch">,
  revision: string,
  base: string,
) =>
  changedPaths(lease.run, lease.cwd, base, revision).pipe(
    Effect.map((paths) => ({
      revision,
      base,
      ref: savedRef(lease.branch, revision),
      ...listed(paths),
    })),
  )

// The committer date of the base keeps a repeated request on the same files idempotent.
export const recordSave = (lease: Lease, head: string, tree: string) =>
  Effect.gen(function* () {
    const { run, cwd, branch } = lease
    const seconds = trimmed(yield* git(run, cwd, "show", "-s", "--format=%ct", head))
    if (!/^\d+$/u.test(seconds)) return yield* Effect.fail(unavailable())
    const dated: Git = (args) => run(args, { date: "@" + seconds + " +0000" })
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
      saveMessage,
    )
    const revision = trimmed(raw)
    if (!oid.test(revision)) return yield* Effect.fail(unavailable())
    const ref = savedRef(branch, revision)
    const found = yield* git(run, cwd, "for-each-ref", "--format=%(objectname)", ref)
    if (found === "") yield* git(run, cwd, "update-ref", "--no-deref", ref, revision, "")
    else if (trimmed(found) !== revision) return yield* Effect.fail(conflict())
    return yield* describeSaved(lease, revision, head)
  })

/**
 * Whether every path of the checkout holds either its head version or its saved version.
 * This is the state left by an interrupted cleaning, or a checkout that was never cleaned.
 */
const between = (run: Git, cwd: string, head: string, current: string, saved: string) =>
  Effect.gen(function* () {
    const edited = new Set(yield* changedPaths(run, cwd, head, current))
    const different = yield* changedPaths(run, cwd, current, saved)
    return !different.some((path) => edited.has(path))
  })

/**
 * Move the checkout from the tree its files currently hold to another tree. Git refuses a file
 * changed since `from` was recorded and never touches a file it does not know. On refusal, the
 * checkout's index returns to the branch head and no file has changed.
 */
export const settle = (lease: Lease, from: string, to: string) =>
  Effect.gen(function* () {
    const { run, cwd } = lease
    const refresh: Git = (args) => run(args, { accept: 1 })
    yield* git(run, cwd, "read-tree", from)
    yield* git(refresh, cwd, "update-index", "-q", "--refresh")
    if (from === to) return
    const moved = yield* Effect.result(git(run, cwd, "read-tree", "-m", "-u", from, to))
    if (moved._tag === "Success") return
    yield* git(run, cwd, "read-tree", "HEAD")
    yield* git(refresh, cwd, "update-index", "-q", "--refresh")
    return yield* Effect.fail(dirty())
  })

const Revision = Schema.String.check(Schema.isPattern(oid))
// One registry per lease owner. It survives a lost reply and an interrupted cleaning.
const Entry = Schema.Struct({
  base: Revision,
  saved: Revision,
  target: Revision,
  phase: Schema.Literals(["cleaning", "done"]),
})
export type RegistryEntry = typeof Entry.Type
const decodeEntry = Schema.decodeUnknownEffect(Schema.fromJsonString(Entry), {
  onExcessProperty: "error",
})

export const registryFile = (
  lease: Pick<Lease, "file" | "receipt">,
  kind: "saved" | "restore" | "checkpoint",
) => join(dirname(lease.file), kind + "-" + lease.receipt.owner + ".json")

export const readRegistry = (file: string) =>
  readStorageFile(file).pipe(
    Effect.flatMap((raw) => (raw === undefined ? Effect.succeed(null) : decodeEntry(raw))),
    Effect.mapError(uncertain),
  )

export const writeRegistry = (file: string, entry: RegistryEntry) =>
  publishStorageFile(file, new TextEncoder().encode(JSON.stringify(entry))).pipe(
    Effect.mapError(uncertain),
  )

/** An active lease whose agent is at rest, with its checkout verified. */
export const activeCheckout = (lease: Lease) =>
  Effect.gen(function* () {
    const { receipt, file } = lease
    if (receipt.phase !== "active" || receipt.proof === null) return yield* Effect.fail(conflict())
    const verified = yield* verify(lease, receipt.proof)
    yield* stillOwned(file, receipt)
    yield* checkIndex(lease, verified.admin)
    return verified
  })

const finishCleaning = (lease: Lease, file: string, entry: RegistryEntry, current: string) =>
  Effect.gen(function* () {
    const { receipt } = lease
    yield* settle(lease, current, yield* treeOf(lease.run, lease.cwd, entry.target))
    const after = yield* verify(lease, receipt.proof)
    if (after.ready.head !== entry.target) return yield* Effect.fail(uncertain())
    yield* clean(lease, after.admin)
    yield* stillOwned(lease.file, receipt)
    yield* writeRegistry(file, { ...entry, phase: "done" })
  }).pipe(Effect.mapError((code) => (code === "Dirty" ? code : uncertain())))

/**
 * Save the uncommitted changes of an active checkout on refs/codex-mod/saved/, then restore it
 * to its branch head. The caller guarantees that the agent is at rest. A repeated request on a
 * checkout left between the head and the recorded save returns that same save.
 */
export const shelve = (lease: Lease) =>
  Effect.gen(function* () {
    const { run, cwd } = lease
    const { ready, admin } = yield* activeCheckout(lease)
    const head = ready.head
    const file = registryFile(lease, "saved")
    const previous = yield* readRegistry(file)
    const repeated = previous !== null && previous.base === head && previous.target === head
    if ((yield* Effect.result(clean(lease, admin)))._tag === "Success") {
      if (!repeated) return { _tag: "Shelved", saved: null } as const
      if (previous.phase !== "done") yield* writeRegistry(file, { ...previous, phase: "done" })
      return { _tag: "Shelved", saved: yield* describeSaved(lease, previous.saved, head) } as const
    }
    yield* inspectChanges(lease)
    const current = yield* workingTree(lease, admin, head)
    const headTree = yield* treeOf(run, cwd, head)
    if (repeated && (yield* between(run, cwd, head, current, previous.saved))) {
      yield* finishCleaning(lease, file, previous, current)
      return { _tag: "Shelved", saved: yield* describeSaved(lease, previous.saved, head) } as const
    }
    if (current === headTree) {
      // Files match the head. Only a staged index from an interrupted operation remains.
      yield* settle(lease, headTree, headTree)
      yield* clean(lease, admin)
      return { _tag: "Shelved", saved: null } as const
    }
    const saved = yield* recordSave(lease, head, current)
    const entry = { base: head, saved: saved.revision, target: head, phase: "cleaning" } as const
    yield* writeRegistry(file, entry)
    // Every change is now reachable from the dedicated ref. Only then restore the checkout.
    if ((yield* treeOf(run, cwd, saved.revision)) !== current)
      return yield* Effect.fail(uncertain())
    yield* finishCleaning(lease, file, entry, current)
    return { _tag: "Shelved", saved } as const
  })
