import type { WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { conflict, oid, saveReceipt, unavailable } from "./files.ts"
import { clean, git, verify } from "./git.ts"
import { author, classify, dated, withoutSkipped } from "./restore.ts"
import {
  activeCheckout,
  describeSaved,
  type Lease,
  listed,
  readRegistry,
  recordSave,
  refuseUnsafeConfig,
  type RegistryEntry,
  registryFile,
  settle,
  treeOf,
  trimmed,
  workingTree,
  writeRegistry,
} from "./shelve.ts"

const uncertain = () => "Unconfirmed" as const
type Scope = Pick<WorktreeRequest, "plugin" | "projectId">

// The commit the branch reaches: the save itself, or the save without the skipped paths.
const target = (lease: Lease, scope: Scope, head: string, saved: string) =>
  Effect.gen(function* () {
    const { skipped } = yield* classify(lease, scope, head, saved)
    if (skipped.length === 0) return { target: saved, skipped }
    const tree = yield* withoutSkipped(lease, yield* treeOf(lease.run, lease.root, saved), skipped)
    const run = yield* dated(lease, head, saved)
    const raw = yield* git(
      run,
      lease.root,
      ...author,
      "commit-tree",
      "--no-gpg-sign",
      tree,
      "-p",
      head,
      "-m",
      "Record work in progress of a ticket attempt\n\n" +
        String(skipped.length) +
        " paths stay only in " +
        saved,
    )
    const revision = trimmed(raw)
    return oid.test(revision) ? { target: revision, skipped } : yield* Effect.fail(unavailable())
  })

const reply = (lease: Lease, scope: Scope, entry: RegistryEntry) =>
  Effect.gen(function* () {
    const { skipped } = yield* classify(lease, scope, entry.base, entry.saved)
    const paths = skipped.map(({ path }) => path)
    return {
      _tag: "Checkpointed",
      saved: yield* describeSaved({ ...lease, cwd: lease.root }, entry.saved, entry.base),
      head: entry.target,
      skipped: listed(paths).paths,
      skippedTotal: paths.length,
    } as const
  })

// Files already hold the target. Move the branch, then the receipt, after a final check.
const advance = (lease: Lease, file: string, entry: RegistryEntry, current: string) =>
  Effect.gen(function* () {
    const { run, root, branch, receipt } = lease
    yield* settle(lease, current, yield* treeOf(run, root, entry.target))
    yield* git(
      run,
      root,
      "update-ref",
      "--no-deref",
      "refs/heads/" + branch,
      entry.target,
      entry.base,
    )
    yield* saveReceipt(lease.file, receipt, { ...receipt, head: entry.target })
    const after = yield* verify(lease, receipt.proof)
    if (after.ready.head !== entry.target) return yield* Effect.fail(uncertain())
    yield* clean(lease, after.admin)
    yield* writeRegistry(file, { ...entry, phase: "done" })
  }).pipe(Effect.mapError((code) => (code === "Dirty" ? code : uncertain())))

/**
 * Record an at-rest agent's checkout on its branch without removing its files. Only skipped
 * paths leave the checkout, and they stay in the save. A repeated request after a lost reply
 * or an interruption returns the same result.
 */
export const checkpoint = (lease: Lease, scope: Scope) =>
  Effect.gen(function* () {
    const { run, root, receipt } = lease
    const { ready, admin } = yield* activeCheckout(lease)
    const head = ready.head
    const file = registryFile(lease, "checkpoint")
    const previous = yield* readRegistry(file)
    const settled = yield* Effect.result(clean(lease, admin))
    if (previous?.target === head && settled._tag === "Success") {
      if (receipt.head !== head) yield* saveReceipt(lease.file, receipt, { ...receipt, head })
      if (previous.phase !== "done") yield* writeRegistry(file, { ...previous, phase: "done" })
      return yield* reply(lease, scope, previous)
    }
    if (settled._tag === "Success")
      return { _tag: "Checkpointed", saved: null, head, skipped: [], skippedTotal: 0 } as const
    yield* refuseUnsafeConfig(lease)
    yield* checkFiles(lease)
    const current = yield* workingTree(lease, admin, head)
    const resumable =
      previous?.base === head &&
      previous.phase === "cleaning" &&
      [
        yield* treeOf(run, root, previous.saved),
        yield* treeOf(run, root, previous.target),
      ].includes(current)
    let entry: RegistryEntry
    if (resumable) entry = previous
    else {
      const saved = yield* recordSave(lease, head, current)
      const next = yield* target(lease, scope, head, saved.revision)
      entry = { base: head, saved: saved.revision, target: next.target, phase: "cleaning" }
      yield* writeRegistry(file, entry)
    }
    yield* advance(lease, file, entry, current)
    return yield* reply(lease, scope, entry)
  })

// Ignored files and nested repositories cannot be recorded. Refuse before any change.
const checkFiles = ({ run, cwd }: Lease) =>
  Effect.gen(function* () {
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
    const lines = status === "" ? [] : status.slice(0, -1).split("\0")
    if (lines.some((line) => line.startsWith("!! ") || line.endsWith("/")))
      return yield* Effect.fail("Dirty" as const)
  })
