import type { WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { conflict, oid, saveReceipt, unavailable } from "./files.ts"
import { clean, git, type Git, verify } from "./git.ts"
import {
  author,
  classify,
  contains,
  diverged,
  invalid,
  mergeSaved,
  savedParent,
  type Ticket,
  withoutSkipped,
} from "./restore.ts"
import {
  activeCheckout,
  type Lease,
  listed,
  readRegistry,
  registryFile,
  savedRef,
  settle,
  treeOf,
  trimmed,
  workingTree,
  writeRegistry,
} from "./shelve.ts"

const uncertain = () => "Unconfirmed" as const
type Acquire = Extract<WorktreeRequest, { _tag: "Acquire" }>
type Scope = Pick<WorktreeRequest, "plugin" | "projectId">

const dated = (ticket: Ticket, head: string, saved: string) =>
  Effect.gen(function* () {
    const dates = yield* git(ticket.run, ticket.root, "show", "-s", "--format=%ct", head, saved)
    const seconds = Math.max(...dates.trim().split(/\r?\n/u).map(Number))
    if (!Number.isSafeInteger(seconds) || seconds < 0) return yield* Effect.fail(unavailable())
    const run: Git = (args) => ticket.run(args, { date: "@" + String(seconds) + " +0000" })
    return run
  })

/**
 * Compute the head a checkout reaches when it takes a save of its key. The same inputs give
 * the same commit. Only unreferenced objects are written.
 */
export const restorePlan = (ticket: Ticket, scope: Scope, head: string, saved: string) =>
  Effect.gen(function* () {
    const parent = yield* savedParent(ticket, saved)
    if (yield* contains(ticket, saved, head)) return yield* Effect.fail(invalid())
    let tree: string
    let merged = false
    if (parent === head) tree = yield* treeOf(ticket.run, ticket.root, saved)
    else if (yield* contains(ticket, parent, head)) {
      tree = yield* mergeSaved(ticket, parent, head, saved)
      merged = true
    } else return yield* Effect.fail(diverged())
    const { restorable, skipped } = yield* classify(ticket, scope, head, tree)
    const kept = yield* withoutSkipped(ticket, tree, skipped)
    let target = saved
    if (merged || skipped.length > 0) {
      const run = yield* dated(ticket, head, saved)
      const note =
        skipped.length === 0
          ? ""
          : "\n\n" +
            String(skipped.length) +
            " paths stay only in " +
            savedRef(ticket.branch, saved)
      const raw = yield* git(
        run,
        ticket.root,
        ...author,
        "commit-tree",
        "--no-gpg-sign",
        kept,
        "-p",
        head,
        "-m",
        "Restore saved changes " + saved + note,
      )
      target = trimmed(raw)
      if (!oid.test(target)) return yield* Effect.fail(unavailable())
    }
    return {
      saved,
      from: head,
      target,
      merged,
      paths: restorable.map(({ path }) => path),
      skipped: skipped.map(({ path }) => path),
    }
  })

type Plan = Effect.Success<ReturnType<typeof restorePlan>>
const restored = ({ saved, from, merged, paths, skipped }: Plan) => ({
  saved,
  from,
  merged,
  ...listed(paths),
  skipped: listed(skipped).paths,
  skippedTotal: skipped.length,
})

const ticketOf = (lease: Lease): Ticket => lease

const ready = (lease: Lease, plan: Plan) =>
  ({
    _tag: "Ready",
    cwd: lease.cwd,
    branch: lease.branch,
    head: plan.target,
    restored: restored(plan),
  }) as const

/**
 * Bring a save into the checkout of a fresh lease, before the agent's first turn. The branch
 * moves only once the files hold the target. A repeated request returns the same result.
 */
export const restoreInto = (lease: Lease, request: Acquire, saved: string) =>
  Effect.gen(function* () {
    const { run, root, branch, receipt } = lease
    const checkout = yield* activeCheckout(lease)
    const head = checkout.ready.head
    const file = registryFile(lease, "restore")
    const entry = yield* readRegistry(file)
    if (entry !== null && entry.saved === saved && entry.target === head) {
      const plan = yield* restorePlan(lease, request, entry.base, saved)
      if (plan.target !== head) return yield* Effect.fail(uncertain())
      if (receipt.head !== head) yield* saveReceipt(lease.file, receipt, { ...receipt, head })
      yield* clean(lease, checkout.admin)
      if (entry.phase !== "done") yield* writeRegistry(file, { ...entry, phase: "done" })
      return ready(lease, plan)
    }
    if (head !== receipt.head) return yield* Effect.fail(conflict())
    const plan = yield* restorePlan(ticketOf(lease), request, head, saved)
    const resuming = entry?.saved === saved && entry.base === head && entry.target === plan.target
    if (!resuming) yield* clean(lease, checkout.admin)
    const next = { base: head, saved, target: plan.target, phase: "cleaning" } as const
    yield* writeRegistry(file, next)
    return yield* Effect.gen(function* () {
      const from = yield* treeOf(run, root, head)
      const to = yield* treeOf(run, root, plan.target)
      const current = resuming ? yield* workingTree(lease, checkout.admin, head) : from
      if (current !== from && current !== to) return yield* Effect.fail("Dirty" as const)
      yield* settle(lease, current, to)
      yield* git(run, root, "update-ref", "--no-deref", "refs/heads/" + branch, plan.target, head)
      const moved = { ...receipt, head: plan.target }
      yield* saveReceipt(lease.file, receipt, moved)
      const after = yield* verify(lease, receipt.proof)
      if (after.ready.head !== plan.target) return yield* Effect.fail(uncertain())
      yield* clean(lease, after.admin)
      yield* writeRegistry(file, { ...next, phase: "done" })
      return ready(lease, plan)
    }).pipe(Effect.mapError((code) => (code === "Dirty" ? code : uncertain())))
  })
