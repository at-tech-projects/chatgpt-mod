import type { WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { conflict } from "./files.ts"
import { git } from "./git.ts"
import { classify, contains, mergeSaved, rawChanges, savedParent, type Ticket } from "./restore.ts"
import { describeSaved, entries, savedRef, trimmed } from "./shelve.ts"

type Scope = Pick<WorktreeRequest, "plugin" | "projectId">
const patchLimit = 256 * 1024

/** Every save of this key whose ref and commit match the host's own saves. */
export const listSaved = (ticket: Ticket) =>
  Effect.gen(function* () {
    const { run, root, branch } = ticket
    const prefix = "refs/codex-mod/saved/" + branch.slice("codex-mod/".length) + "/"
    const raw = yield* git(run, root, "for-each-ref", "--format=%(objectname) %(refname)", prefix)
    const found = []
    for (const line of raw.split(/\r?\n/u).filter(Boolean)) {
      const [revision = "", ref, ...extra] = line.split(" ")
      if (extra.length > 0 || ref !== savedRef(branch, revision)) continue
      const parent = yield* Effect.result(savedParent(ticket, revision))
      if (parent._tag === "Failure") continue
      found.push(yield* describeSaved({ run, cwd: root, branch }, revision, parent.success))
      if (found.length === 64) break
    }
    return { _tag: "SavedList", entries: found } as const
  })

const applies = (ticket: Ticket, parent: string, head: string | null, saved: string) =>
  Effect.gen(function* () {
    if (head === null) return "conflict" as const
    if (yield* contains(ticket, saved, head)) return "contained" as const
    if (parent === head) return "direct" as const
    if (!(yield* contains(ticket, parent, head))) return "conflict" as const
    const merged = yield* Effect.result(mergeSaved(ticket, parent, head, saved))
    if (merged._tag === "Success") return "merge" as const
    if (merged.failure === "Diverged") return "conflict" as const
    return yield* Effect.fail(merged.failure)
  })

const count = (value: string) => (/^\d+$/u.test(value) ? Number(value) : null)

// Line counts per path. Git reports "-" for both counts of a binary file.
const lineCounts = ({ run, root }: Ticket, from: string, to: string) =>
  Effect.gen(function* () {
    const raw = yield* git(
      run,
      root,
      "diff-tree",
      "-r",
      "--numstat",
      "--no-renames",
      "-z",
      from,
      to,
    )
    const counts = new Map<string, { added: number | null; removed: number | null }>()
    for (const entry of entries(raw)) {
      const [added = "", removed = "", ...rest] = entry.split("\t")
      counts.set(rest.join("\t"), { added: count(added), removed: count(removed) })
    }
    return counts
  })

const objects = ({ run, root }: Ticket, revision: string | null, paths: readonly string[]) =>
  Effect.gen(function* () {
    const found = new Map<string, string>()
    if (revision === null || paths.length === 0) return found
    const raw = yield* git(
      run,
      root,
      "ls-tree",
      "-r",
      "-z",
      "--full-tree",
      revision,
      "--",
      ...paths,
    )
    for (const entry of entries(raw)) {
      const [meta = "", ...path] = entry.split("\t")
      const [mode, , blob] = meta.split(" ")
      found.set(path.join("\t"), String(mode) + " " + String(blob))
    }
    return found
  })

const patchOf = ({ run, root }: Ticket, from: string, to: string, paths: readonly string[]) =>
  Effect.gen(function* () {
    if (paths.length === 0) return { patch: "", truncated: false }
    const result = yield* Effect.result(
      git(
        run,
        root,
        "diff-tree",
        "-p",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--no-renames",
        from,
        to,
        "--",
        ...paths,
      ),
    )
    if (result._tag === "Failure") return { patch: "", truncated: true }
    const text = result.success
    if (text.length <= patchLimit) return { patch: text, truncated: false }
    const cut = text.lastIndexOf("\n", patchLimit)
    return { patch: text.slice(0, cut > 0 ? cut + 1 : patchLimit), truncated: true }
  })

/**
 * Read-only description of a save: its files, whether it still applies to the branch and the
 * text diff of the paths a restore would take. Skipped paths never appear in the diff.
 */
export const inspectSaved = (ticket: Ticket, scope: Scope, head: string | null, saved: string) =>
  Effect.gen(function* () {
    const parent = yield* savedParent(ticket, saved)
    const changes = yield* rawChanges(ticket, parent, saved)
    const { restorable } = yield* classify(ticket, scope, parent, saved)
    const kept = new Set(restorable.map(({ path }) => path))
    const shown = changes.slice(0, 200)
    const paths = shown.map(({ path }) => path)
    const counts = yield* lineCounts(ticket, parent, saved)
    const atSave = yield* objects(ticket, saved, paths)
    const atHead = yield* objects(ticket, head, paths)
    const files = shown.map(({ path, status }) => {
      const { added = null, removed = null } = counts.get(path) ?? {}
      const now = atHead.get(path)
      const presence =
        now === atSave.get(path) ? "saved" : now === undefined ? "missing" : "changed"
      return {
        path,
        change: status === "A" ? "added" : status === "D" ? "deleted" : "modified",
        binary: added === null,
        added,
        removed,
        restorable: kept.has(path),
        atHead: presence,
      } as const
    })
    const { patch, truncated } = yield* patchOf(
      ticket,
      parent,
      saved,
      paths.filter((path) => kept.has(path)).slice(0, 64),
    )
    return {
      _tag: "SavedChanges",
      revision: saved,
      base: parent,
      applies: yield* applies(ticket, parent, head, saved),
      files: files.filter(({ path }) => /^[^\p{Cc}]{1,512}$/u.test(path) && path.trim() === path),
      total: changes.length,
      patch,
      truncated,
    } as const
  })

/** Remove a save on explicit request. The ref must still name the same commit. */
export const dropSaved = ({ run, root, branch }: Ticket, revision: string) =>
  Effect.gen(function* () {
    const ref = savedRef(branch, revision)
    const found = trimmed(yield* git(run, root, "for-each-ref", "--format=%(objectname)", ref))
    if (found === "") return { _tag: "Dropped" } as const
    if (found !== revision) return yield* Effect.fail(conflict())
    yield* git(run, root, "update-ref", "--no-deref", "-d", ref, revision)
    return { _tag: "Dropped" } as const
  })
