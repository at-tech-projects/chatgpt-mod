import { randomBytes } from "node:crypto"
import { unlink } from "node:fs/promises"
import { join } from "node:path"

import type { WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { authorized, safePaths, unambiguous, unsafeConfig } from "./changes.ts"
import { oid, unavailable } from "./files.ts"
import { git, type Git } from "./git.ts"
import { entries, saveMessage, savedRef, trimmed } from "./shelve.ts"

export const invalid = () => "InvalidRequest" as const
export const diverged = () => "Diverged" as const
export const author = ["-c", "user.name=Codex Mod", "-c", "user.email=codex-mod@localhost"]
const regular = /^100(?:644|755)$/u

/** The repository and branch of one ticket key, read from the main checkout. */
export interface Ticket {
  readonly run: Git
  readonly root: string
  readonly common: string
  readonly branch: string
}
type Scope = Pick<WorktreeRequest, "plugin" | "projectId">

/** Whether every commit reachable from `revision` is also reachable from `target`. */
export const contains = ({ run, root }: Ticket, revision: string, target: string) =>
  git(run, root, "rev-list", "--max-count=1", revision, "--not", target).pipe(
    Effect.map((output) => output === ""),
  )

/** A save of this key: its dedicated ref, one parent, the host identity and message. */
export const savedParent = (ticket: Ticket, revision: string) =>
  Effect.gen(function* () {
    const { run, root, branch } = ticket
    const ref = savedRef(branch, revision)
    const found = yield* git(run, root, "for-each-ref", "--format=%(objectname)", ref)
    if (trimmed(found) !== revision) return yield* Effect.fail(invalid())
    const raw = yield* git(run, root, "cat-file", "commit", revision)
    const split = raw.indexOf("\n\n")
    const header = raw.slice(0, Math.max(split, 0)).split("\n")
    const parents = header.filter((line) => line.startsWith("parent "))
    const signed = header.some((line) => line.startsWith("author Codex Mod <codex-mod@localhost> "))
    const [parent] = parents
    if (
      split < 0 ||
      parents.length !== 1 ||
      parent === undefined ||
      !signed ||
      raw.slice(split + 2) !== saveMessage + "\n"
    )
      return yield* Effect.fail(invalid())
    const base = parent.slice("parent ".length)
    return oid.test(base) ? base : yield* Effect.fail(invalid())
  })

export interface Change {
  readonly path: string
  readonly oldMode: string
  readonly newMode: string
  readonly oldBlob: string
  readonly status: string
}

export const rawChanges = ({ run, root }: Ticket, from: string, to: string) =>
  Effect.gen(function* () {
    const raw = yield* git(
      run,
      root,
      "diff-tree",
      "-r",
      "--raw",
      "--no-renames",
      "--no-abbrev",
      "-z",
      from,
      to,
    )
    const fields = entries(raw)
    const changes: Change[] = []
    for (let index = 0; index + 1 < fields.length; index += 2) {
      const [oldMode, newMode, oldBlob, , status] = (fields[index] ?? "").slice(1).split(" ")
      const path = fields[index + 1]
      if ([oldMode, newMode, oldBlob, status, path].some((field) => field === undefined))
        return yield* Effect.fail(unavailable())
      changes.push({
        path: path ?? "",
        oldMode: oldMode ?? "",
        newMode: newMode ?? "",
        oldBlob: oldBlob ?? "",
        status: status ?? "",
      })
    }
    return changes
  })

// Attributes come from the resulting tree, as they would on checkout.
const filtered = ({ run, root }: Ticket, tree: string, paths: readonly string[]) =>
  Effect.gen(function* () {
    if (paths.length === 0) return new Set<string>()
    const input = new TextEncoder().encode(paths.join("\0") + "\0")
    const feed: Git = (args) => run(args, { input })
    const raw = yield* git(feed, root, "check-attr", "--source=" + tree, "-z", "--stdin", "filter")
    const fields = entries(raw)
    const found = new Set<string>()
    for (let index = 0; index + 2 < fields.length; index += 3) {
      const [path, , value] = fields.slice(index, index + 3)
      if (path !== undefined && value !== "unspecified") found.add(path)
    }
    return found
  })

/**
 * Split the changes from `head` to `tree` into the paths the host would commit for an agent
 * and the others. Only regular files and their removal qualify.
 */
export const classify = (ticket: Ticket, scope: Scope, head: string, tree: string) =>
  Effect.gen(function* () {
    const changes = yield* rawChanges(ticket, head, tree)
    const allowed = yield* authorized(ticket.common, scope)
    const withFilter = yield* filtered(
      ticket,
      tree,
      changes.map(({ path }) => path),
    )
    const known = entries(
      yield* git(ticket.run, ticket.root, "ls-tree", "-r", "--name-only", "-z", head),
    )
    const restorable: Change[] = []
    const skipped: Change[] = []
    for (const change of changes) {
      const { path, status, oldMode, newMode } = change
      const file =
        status === "D"
          ? regular.test(oldMode)
          : regular.test(newMode) && (status === "A" || regular.test(oldMode))
      const unique = status !== "A" || unambiguous([...known, path])
      if (file && unique && safePaths([path], allowed) && !withFilter.has(path)) {
        restorable.push(change)
        if (status === "A") known.push(path)
      } else skipped.push(change)
    }
    return { restorable, skipped }
  })

// Skipped paths keep their head version, or stay absent. The checkout index is untouched.
export const withoutSkipped = (ticket: Ticket, tree: string, skipped: readonly Change[]) =>
  Effect.gen(function* () {
    if (skipped.length === 0) return tree
    const index = join(ticket.common, "codex-mod-restore-" + randomBytes(8).toString("hex"))
    const records = skipped
      .map(({ path, status, oldMode, oldBlob }) =>
        status === "A"
          ? "0 " + "0".repeat(oldBlob.length) + "\t" + path
          : oldMode + " " + oldBlob + "\t" + path,
      )
      .join("\0")
    const input = new TextEncoder().encode(records + "\0")
    const pinned: Git = (args) => ticket.run(args, { index })
    const feed: Git = (args) => ticket.run(args, { index, input })
    return yield* Effect.gen(function* () {
      yield* git(pinned, ticket.root, "read-tree", tree)
      yield* git(feed, ticket.root, "update-index", "-z", "--index-info")
      const written = trimmed(yield* git(pinned, ticket.root, "write-tree"))
      return oid.test(written) ? written : yield* Effect.fail(unavailable())
    }).pipe(Effect.ensuring(Effect.promise(() => unlink(index).catch(() => null))))
  })

const refuseMergeConfig = ({ run, root }: Ticket) =>
  Effect.gen(function* () {
    const keys = yield* git(run, root, "config", "--list", "--name-only", "-z")
    const driver = /^merge\..*\.driver$/iu
    if (keys.split("\0").some((key) => unsafeConfig.test(key) || driver.test(key)))
      return yield* Effect.fail("PermissionDenied" as const)
  })

/** Combine a save with a branch that moved since. Any overlap refuses with Diverged. */
export const mergeSaved = (ticket: Ticket, parent: string, head: string, saved: string) =>
  Effect.gen(function* () {
    yield* refuseMergeConfig(ticket)
    const accept: Git = (args) => ticket.run(args, { accept: 1 })
    const raw = yield* git(
      accept,
      ticket.root,
      "merge-tree",
      "--write-tree",
      "--name-only",
      "-z",
      "--no-messages",
      "--merge-base=" + parent,
      head,
      saved,
    )
    const [tree, ...paths] = raw.split("\0")
    if (tree === undefined || !oid.test(tree)) return yield* Effect.fail(unavailable())
    if (paths.some((path) => path !== "")) return yield* Effect.fail(diverged())
    return tree
  })

/** A Git runner whose commits carry the newest date of two revisions, so they repeat exactly. */
export const dated = (ticket: Ticket, head: string, saved: string) =>
  Effect.gen(function* () {
    const dates = yield* git(ticket.run, ticket.root, "show", "-s", "--format=%ct", head, saved)
    const seconds = Math.max(...dates.trim().split(/\r?\n/u).map(Number))
    if (!Number.isSafeInteger(seconds) || seconds < 0) return yield* Effect.fail(unavailable())
    const run: Git = (args) => ticket.run(args, { date: "@" + String(seconds) + " +0000" })
    return run
  })
